// Interactive in-chat compile viewer (MCP App, io.modelcontextprotocol/ui).
// Runs in a sandboxed iframe with no network access; all data arrives via the
// host's tool-result notification, and actions go back through callServerTool.

import { App } from "@modelcontextprotocol/ext-apps";
import css from "./compile-app.css?inline";
import { createSignal, For, Show } from "solid-js";
import { render } from "@solidjs/web";

type CompileResult = {
  status?: string;
  built_cleanly?: boolean;
  pdf_available?: boolean;
  page_count?: number;
  error_count?: number;
  warning_count?: number;
  first_errors?: string[];
  log_bytes?: number;
  compile_time_ms?: number;
  total_time_ms?: number;
  output_files?: string[];
};

type LogResult = {
  log?: string;
  log_bytes?: number;
  error_count?: number;
  error_lines?: string[];
  warning_count?: number;
};

type LabelsResult = {
  count?: number;
  page_count?: number;
  labels?: Array<{ label: string; number: string; page: string; title?: string }>;
};

const app = new App({ name: "overleaf-mcp compile viewer", version: "0.1.0" });

const [compile, setCompile] = createSignal<CompileResult | null>(null);
const [log, setLog] = createSignal<LogResult | null>(null);
const [labels, setLabels] = createSignal<LabelsResult | null>(null);
const [tab, setTab] = createSignal<"summary" | "log" | "labels">("summary");
const [busy, setBusy] = createSignal<string | null>(null);
const [notice, setNotice] = createSignal<string | null>(null);

function readStructured(params: unknown): Record<string, unknown> | null {
  if (!params || typeof params !== "object") return null;
  const p = params as { structuredContent?: unknown; content?: Array<{ type: string; text?: string }> };
  if (p.structuredContent && typeof p.structuredContent === "object") {
    return p.structuredContent as Record<string, unknown>;
  }
  const text = p.content?.find((c) => c.type === "text")?.text;
  if (text) {
    try {
      const parsed: unknown = JSON.parse(text);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return null;
}

function resultText(params: unknown): string {
  if (!params || typeof params !== "object") return "";
  const p = params as { content?: Array<{ type: string; text?: string }> };
  return p.content?.find((c) => c.type === "text")?.text ?? "";
}

function isError(params: unknown): boolean {
  return Boolean(params && typeof params === "object" && (params as { isError?: boolean }).isError);
}

function applyStructured(data: Record<string, unknown>): boolean {
  if ("built_cleanly" in data || "first_errors" in data) {
    setCompile(data as CompileResult);
    setTab("summary");
    setLog(null);
    setLabels(null);
    return true;
  }
  if ("log" in data) {
    setLog(data as LogResult);
    setTab("log");
  } else if ("labels" in data) {
    setLabels(data as LabelsResult);
    setTab("labels");
  }
  return false;
}

app.addEventListener("toolresult", (event) => {
  const params = (event as unknown as { result?: unknown }).result ?? event;
  if (isError(params)) {
    setNotice(resultText(params) || "Tool call failed.");
    setBusy(null);
    return;
  }
  const data = readStructured(params);
  if (!data) return;
  if (applyStructured(data)) setNotice(null);
  setBusy(null);
});

app.addEventListener("toolcancelled", () => {
  setBusy(null);
  setNotice("Tool call was cancelled.");
});

async function call(name: string, label: string) {
  setBusy(label);
  setNotice(null);
  try {
    const result = await app.callServerTool({ name, arguments: {} });
    // Some hosts push the result via toolresult, others resolve callServerTool.
    if (isError(result)) {
      setNotice(resultText(result) || `${name} failed.`);
    } else {
      const data = readStructured(result);
      if (data) applyStructured(data);
    }
  } catch (error) {
    setNotice(error instanceof Error ? error.message : String(error));
  } finally {
    setBusy(null);
  }
}

function AppView() {
  return (
    <main>
      <header>
        <div>
          <h1>Compile viewer</h1>
          <p class="sub">Overleaf LaTeX build</p>
        </div>
        <div class="actions">
          <button disabled={busy() !== null} onClick={() => void call("compile", "Compiling")}>
            {busy() === "Compiling" ? "Compiling..." : "Recompile"}
          </button>
          <button disabled={busy() !== null} onClick={() => void call("read_log", "Reading log")}>
            Log
          </button>
          <button disabled={busy() !== null} onClick={() => void call("label_pages", "Reading labels")}>
            Labels
          </button>
        </div>
      </header>

      <Show when={notice()}>
        <p class="notice">{notice()}</p>
      </Show>

      <Show when={compile()} fallback={<p class="empty">Waiting for a compile result. Ask the assistant to compile the project, or press Recompile.</p>}>
        {(c) => (
          <>
            <div class="status">
              <span class={"badge " + (c().built_cleanly ? "ok" : "err")}>
                {c().built_cleanly ? "Built cleanly" : "Errors"}
              </span>
              <span>status: {c().status ?? "unknown"}</span>
              <Show when={c().page_count}><span>{c().page_count} pages</span></Show>
              <Show when={c().error_count !== undefined}><span>{c().error_count} errors</span></Show>
              <Show when={c().warning_count !== undefined}><span>{c().warning_count} warnings</span></Show>
              <Show when={c().compile_time_ms}><span>{c().compile_time_ms} ms</span></Show>
            </div>

            <nav>
              <button class={{ active: tab() === "summary" }} onClick={() => setTab("summary")}>Summary</button>
              <button class={{ active: tab() === "log" }} onClick={() => setTab("log")}>Log</button>
              <button class={{ active: tab() === "labels" }} onClick={() => setTab("labels")}>Labels</button>
            </nav>

            <Show when={tab() === "summary"}>
              <Show
                when={(c().first_errors?.length ?? 0) > 0}
                fallback={<p class="empty">No LaTeX errors detected.</p>}
              >
                <section>
                  <h2>Errors</h2>
                  <ul class="errors">
                    <For each={c().first_errors}>{(line) => <li>{line}</li>}</For>
                  </ul>
                </section>
              </Show>
              <Show when={(c().output_files?.length ?? 0) > 0}>
                <section>
                  <h2>Output files</h2>
                  <p class="mono">{c().output_files?.join("  ")}</p>
                </section>
              </Show>
            </Show>

            <Show when={tab() === "log"}>
              <Show
                when={log()}
                fallback={<p class="empty"><button onClick={() => void call("read_log", "Reading log")}>Load full log</button></p>}
              >
                {(l) => (
                  <section>
                    <h2>{l().error_count ?? 0} error line(s), {l().warning_count ?? 0} warnings, {l().log_bytes ?? 0} bytes</h2>
                    <Show when={(l().error_lines?.length ?? 0) > 0}>
                      <ul class="errors">
                        <For each={l().error_lines}>{(line) => <li>{line}</li>}</For>
                      </ul>
                    </Show>
                    <pre>{l().log}</pre>
                  </section>
                )}
              </Show>
            </Show>

            <Show when={tab() === "labels"}>
              <Show
                when={labels()}
                fallback={<p class="empty"><button onClick={() => void call("label_pages", "Reading labels")}>Load page labels</button></p>}
              >
                {(l) => (
                  <section>
                    <h2>{l().count ?? 0} labels{l().page_count ? `, ${l().page_count} pages` : ""}</h2>
                    <ul class="labels">
                      <For each={l().labels}>
                        {(item) => (
                          <li><span class="page">p.{item.page}</span> <code>{item.label}</code> ({item.number}{item.title ? `: ${item.title}` : ""})</li>
                        )}
                      </For>
                    </ul>
                  </section>
                )}
              </Show>
            </Show>
          </>
        )}
      </Show>
    </main>
  );
}

const style = document.createElement("style");
style.textContent = css;
document.head.appendChild(style);

const root = document.getElementById("root");
if (root) {
  render(() => <AppView />, root);
  void app.connect();
}

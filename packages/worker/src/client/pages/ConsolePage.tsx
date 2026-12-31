import { createSignal, Show } from "solid-js";
import { ApiError, apiGet, apiPost, type ConsoleInfo } from "../api";
import { ConnectionCard } from "../components/ConnectionCard";
import { EndpointCard } from "../components/EndpointCard";
import { AppShell } from "../components/layout/AppShell";
import { PageHeading } from "../components/layout/PageHeading";
import { Alert } from "../components/ui/Alert";
import { PageSpinner } from "../components/ui/Spinner";

export function ConsolePage() {
  const [info, setInfo] = createSignal<ConsoleInfo | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [flash, setFlash] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);

  async function load() {
    const params = new URLSearchParams(window.location.search);
    if (params.get("connected") === "1") setFlash("Overleaf connection saved.");
    else if (params.get("disconnected") === "1") setFlash("Overleaf connection removed.");
    try {
      setInfo(await apiGet<ConsoleInfo>("/api/console"));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        window.location.assign("/login?next=%2Fconsole");
        return;
      }
      setError(err instanceof Error ? err.message : "Could not load the console.");
    }
  }
  void load();

  async function disconnect() {
    if (busy()) return;
    setBusy(true);
    setError(null);
    try {
      await apiPost("/api/disconnect");
      setInfo((prev) => (prev ? { ...prev, connection: { state: "none" } } : prev));
      setFlash("Overleaf connection removed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disconnect Overleaf.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell user={info()?.user ?? null} active="console">
      <PageHeading
        eyebrow="Workspace · Session Control"
        title="Console"
        description="Your private Overleaf connection and the MCP endpoint clients connect to."
      />
      <Show
        when={info()}
        fallback={
          <Show when={error()} fallback={<PageSpinner />}>
            {(message) => <Alert variant="error">{message()}</Alert>}
          </Show>
        }
      >
        {(current) => (
          <>
            <Show when={error()}>
              <Alert variant="error">{error()}</Alert>
            </Show>
            <Show when={flash()}>
              <Alert variant="success">{flash()}</Alert>
            </Show>
            <ConnectionCard
              connection={current().connection}
              busy={busy()}
              onDisconnect={disconnect}
            />
            <EndpointCard
              url={current().mcpResource}
              note="Paste this URL into your MCP client. It discovers OAuth automatically; no client ID or secret is needed. Every project tool accepts project_id; pass it on every call because the session may restart between calls."
            />
          </>
        )}
      </Show>
    </AppShell>
  );
}

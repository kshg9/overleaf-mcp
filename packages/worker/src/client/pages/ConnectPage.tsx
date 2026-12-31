import { createSignal, Show } from "solid-js";
import {
  ApiError,
  apiGet,
  safeLocalNext,
  type ConnectionStatus,
  type ConsoleInfo,
} from "../api";
import { CookieConnectForm } from "../components/CookieConnectForm";
import { CookieGuide } from "../components/CookieGuide";
import {
  FocusBanner,
  FocusedFlow,
  FocusHeader,
  FocusLoading,
  FocusMeta,
  QUIET_LINK_CLASS,
} from "../components/focus/FocusedFlow";
import { Icon } from "../components/ui/Icon";
import { connectionLabel, previewConnection } from "../utils/connection";

export interface ConnectPreview {
  info: ConsoleInfo | null;
  loading?: boolean;
  error?: string | null;
  cookieError?: string | null;
  previewConnection?: ConnectionStatus;
}

export function ConnectPage(props: { preview?: ConnectPreview; embedded?: boolean } = {}) {
  const [info, setInfo] = createSignal<ConsoleInfo | null>(props.preview?.info ?? null);
  const [error, setError] = createSignal<string | null>(props.preview?.error ?? null);
  const [loading, setLoading] = createSignal(props.preview ? (props.preview.loading ?? false) : true);

  async function load() {
    setLoading(true);
    try {
      setInfo(await apiGet<ConsoleInfo>("/api/console"));
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        const back = window.location.pathname + window.location.search;
        window.location.assign(`/login?next=${encodeURIComponent(back)}`);
        return;
      }
      setError(err instanceof Error ? err.message : "Could not load the connect page.");
    } finally {
      setLoading(false);
    }
  }
  if (!props.preview) void load();

  function onConnected(connection: ConnectionStatus) {
    setInfo((prev) => (prev ? { ...prev, connection } : prev));
    if (props.preview) return;
    const next = safeLocalNext(
      new URLSearchParams(window.location.search).get("next"),
      "/console?connected=1",
    );
    window.location.assign(next);
  }

  const submitLabel = () => {
    const state = info()?.connection.state;
    if (state === "connected") return "Replace cookie";
    if (state === "needs_reauth") return "Reconnect Overleaf";
    return "Connect Overleaf";
  };

  const meta = () => {
    if (loading()) return "Overleaf · checking connection";
    const current = info();
    if (!current) return "Overleaf · unavailable";
    return (
      <FocusMeta
        leading={`@${current.user.login}`}
        trailing={connectionLabel(current.connection)}
      />
    );
  };

  return (
    <FocusedFlow
      width="connect"
      embedded={props.embedded}
      note="Overleaf credentials are encrypted with AES-256-GCM and never exposed to MCP clients."
    >
      <FocusHeader title="Connect Overleaf" meta={meta()} />

      <div class="mt-6 flex w-full flex-col gap-5">
        <Show
          when={info()}
          fallback={
            <Show
              when={loading()}
              fallback={
                <div class="flex flex-col gap-4">
                  <Show
                    when={error()}
                    fallback={<FocusBanner tone="danger">Could not load the connect page.</FocusBanner>}
                  >
                    {(message) => <FocusBanner tone="danger">{message()}</FocusBanner>}
                  </Show>
                  <div class="flex items-center gap-2">
                    <a href="/console" class={QUIET_LINK_CLASS}>
                      <Icon name="arrow-left" class="h-3.5 w-3.5" />
                      Back to console
                    </a>
                  </div>
                </div>
              }
            >
              <FocusLoading />
            </Show>
          }
        >
          {(current) => (
            <>
              <div class="w-full divide-y divide-outline rounded-md border border-outline bg-surface">
                <div class="flex items-center justify-between gap-3 px-3.5 py-2.5 text-meta">
                  <span class="shrink-0 text-dim">Overleaf</span>
                  <span
                    class={`inline-flex min-w-0 items-center gap-1.5 font-mono ${
                      current().connection.state === "connected" ? "text-ink" : "text-dim"
                    }`}
                  >
                    <span
                      class={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        current().connection.state === "connected" ? "bg-ink" : "border border-dim"
                      }`}
                      aria-hidden="true"
                    />
                    <span class="truncate">{connectionLabel(current().connection)}</span>
                  </span>
                </div>
              </div>

              <Show when={current().connection.state === "connected"}>
                <FocusBanner tone="success">
                  Connected
                  <Show when={current().connection.email}>
                    {" "}
                    as <span class="font-medium">{current().connection.email}</span>
                  </Show>
                  . Saving a new cookie replaces the stored session.
                </FocusBanner>
              </Show>

              <Show when={current().connection.state === "needs_reauth"}>
                <FocusBanner tone="danger">
                  The previous Overleaf session expired or was rejected. Paste a fresh cookie to
                  reconnect.
                </FocusBanner>
              </Show>

              <CookieConnectForm
                onConnected={onConnected}
                submitLabel={submitLabel()}
                preview={
                  props.preview
                    ? {
                        connection: props.preview.previewConnection ?? previewConnection(),
                        initialError: props.preview.cookieError,
                      }
                    : undefined
                }
              />

              <details class="group">
                <summary class="flex cursor-pointer list-none items-center justify-between gap-2 rounded-sm px-1 py-1 text-meta leading-5 text-dim transition-colors hover:text-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent">
                  <span>Where do I find my Overleaf cookie?</span>
                  <Icon
                    name="chevron-down"
                    class="h-3.5 w-3.5 transition-transform duration-150 group-open:rotate-180"
                  />
                </summary>
                <div class="craft-panel mt-3 p-4">
                  <CookieGuide />
                </div>
              </details>

              <div class="flex items-center justify-between text-ui text-dim">
                <a href="/console" class={QUIET_LINK_CLASS}>
                  <Icon name="arrow-left" class="h-3.5 w-3.5" />
                  Back to console
                </a>
                <a href="/" class="text-ui text-dim transition-colors hover:text-ink">
                  Overview
                </a>
              </div>
            </>
          )}
        </Show>
      </div>
    </FocusedFlow>
  );
}

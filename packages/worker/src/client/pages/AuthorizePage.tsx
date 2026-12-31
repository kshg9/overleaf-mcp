import { createSignal, Show } from "solid-js";
import { ApiError, apiGet, type AuthorizeInfo, type ConnectionStatus } from "../api";
import { ConsentActions } from "../components/ConsentActions";
import { ConsentSummary } from "../components/ConsentSummary";
import {
  FocusBanner,
  FocusedFlow,
  FocusHeader,
  FocusLoading,
  FocusMeta,
  QUIET_LINK_CLASS,
} from "../components/focus/FocusedFlow";

export interface AuthorizePreview {
  info: AuthorizeInfo | null;
  loading?: boolean;
  error?: string | null;
  previewConnection?: ConnectionStatus;
}

export function AuthorizePage(props: { preview?: AuthorizePreview; embedded?: boolean } = {}) {
  const [info, setInfo] = createSignal<AuthorizeInfo | null>(props.preview?.info ?? null);
  const [error, setError] = createSignal<string | null>(props.preview?.error ?? null);
  const [loading, setLoading] = createSignal(props.preview ? (props.preview.loading ?? false) : true);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiGet<AuthorizeInfo>(`/api/authorize${window.location.search}`);
      setInfo(data);
    } catch (err) {
      if (err instanceof ApiError && err.redirectTo) {
        window.location.assign(err.redirectTo);
        return;
      }
      setError(err instanceof Error ? err.message : "Authorization failed.");
    } finally {
      setLoading(false);
    }
  }
  if (!props.preview) void load();

  function onConnected(connection: ConnectionStatus) {
    setInfo((prev) => (prev ? { ...prev, connection } : prev));
    if (!props.preview) void load();
  }

  const title = () => {
    const clientName = info()?.details.clientName;
    return clientName ? `Authorize ${clientName}` : "Authorize";
  };

  const meta = () => {
    const current = info();
    if (!current) return loading() ? "OAuth 2.1 · loading" : "OAuth 2.1 · consent";
    return (
      <FocusMeta
        leading={current.user ? current.user.login : "not signed in"}
        trailing={current.details.clientDomain ?? current.details.redirectHost}
      />
    );
  };

  return (
    <FocusedFlow width="auth" embedded={props.embedded}>
      <FocusHeader title={title()} meta={meta()} />

      <div class="mt-6 flex w-full flex-col gap-5">
        <Show
          when={!loading()}
          fallback={<FocusLoading />}
        >
          <Show
            when={info()}
            fallback={
              <div class="flex flex-col gap-4">
                <FocusBanner tone="danger">{error() ?? "Authorization failed."}</FocusBanner>
                <p class="text-ui leading-snug text-muted">
                  Close this tab and start again from your MCP client.
                </p>
                <div class="flex items-center gap-2 text-ui text-muted">
                  <a href="/" class={QUIET_LINK_CLASS}>
                    Back to overview
                  </a>
                </div>
              </div>
            }
          >
            {(current) => (
              <>
                <ConsentSummary info={current()} />
                <ConsentActions
                  info={current()}
                  onConnected={onConnected}
                  preview={props.preview !== undefined}
                  previewConnection={props.preview?.previewConnection}
                />
              </>
            )}
          </Show>
        </Show>
      </div>
    </FocusedFlow>
  );
}

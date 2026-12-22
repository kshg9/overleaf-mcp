import { createSignal, Show } from "solid-js";
import { ApiError, apiGet, type AuthorizeInfo, type ConnectionStatus } from "../api";
import { ConsentActions } from "../components/ConsentActions";
import { ConsentSummary } from "../components/ConsentSummary";
import { AppShell } from "../components/layout/AppShell";
import { PageHeading } from "../components/layout/PageHeading";
import { Alert } from "../components/ui/Alert";
import { LinkButton } from "../components/ui/Button";
import { PageSpinner } from "../components/ui/Spinner";

export function AuthorizePage() {
  const [info, setInfo] = createSignal<AuthorizeInfo | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [loading, setLoading] = createSignal(true);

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
  void load();

  function onConnected(connection: ConnectionStatus) {
    setInfo((prev) => (prev ? { ...prev, connection } : prev));
    void load();
  }

  return (
    <AppShell user={info()?.user ?? null}>
      <PageHeading
        eyebrow="OAuth 2.1 · Consent"
        title={info() ? `Authorize ${info()!.details.clientName}?` : "Authorize"}
      />
      <Show when={!loading()} fallback={<PageSpinner />}>
        <Show
          when={info()}
          fallback={
            <div class="flex flex-col gap-4">
              <Alert variant="error">{error() ?? "Authorization failed."}</Alert>
              <LinkButton href="/" class="w-fit">
                Return home
              </LinkButton>
            </div>
          }
        >
          {(current) => (
            <>
              <ConsentSummary info={current()} />
              <ConsentActions info={current()} onConnected={onConnected} />
            </>
          )}
        </Show>
      </Show>
    </AppShell>
  );
}

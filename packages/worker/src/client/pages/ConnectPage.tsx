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
import { AppShell } from "../components/layout/AppShell";
import { PageHeading } from "../components/layout/PageHeading";
import { Alert } from "../components/ui/Alert";
import { Card } from "../components/ui/Card";
import { PageSpinner } from "../components/ui/Spinner";

export function ConnectPage() {
  const [info, setInfo] = createSignal<ConsoleInfo | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  async function load() {
    try {
      setInfo(await apiGet<ConsoleInfo>("/api/console"));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        const back = window.location.pathname + window.location.search;
        window.location.assign(`/login?next=${encodeURIComponent(back)}`);
        return;
      }
      setError(err instanceof Error ? err.message : "Could not load the connect page.");
    }
  }
  void load();

  function onConnected(connection: ConnectionStatus) {
    setInfo((prev) => (prev ? { ...prev, connection } : prev));
    const next = safeLocalNext(
      new URLSearchParams(window.location.search).get("next"),
      "/console?connected=1",
    );
    window.location.assign(next);
  }

  return (
    <AppShell user={info()?.user ?? null} active="console">
      <PageHeading
        title="Connect Overleaf"
        back={{ href: "/console", label: "Back to console" }}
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
            <Show when={current().connection.state === "connected"}>
              <Alert variant="info">
                This account is connected to Overleaf
                <Show when={current().connection.email}>
                  {" "}
                  as <span class="font-medium text-ink">{current().connection.email}</span>
                </Show>
                . Validating a new cookie replaces the stored session.
              </Alert>
            </Show>
            <Show when={current().connection.state === "needs_reauth"}>
              <Alert variant="error">
                The previous Overleaf session expired or was rejected. Paste a fresh cookie to
                reconnect.
              </Alert>
            </Show>

            <Card>
              <CookieGuide />
            </Card>

            <Card>
              <h2 class="font-display text-card-title font-medium tracking-tight text-ink">
                Paste your cookie
              </h2>
              <CookieConnectForm onConnected={onConnected} />
            </Card>
          </>
        )}
      </Show>
    </AppShell>
  );
}

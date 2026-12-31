import { createSignal, Show } from "solid-js";
import { apiGet, type SessionInfo } from "../api";
import { AppShell } from "../components/layout/AppShell";
import { EndpointCard } from "../components/EndpointCard";
import { Icon } from "../components/ui/Icon";
import { Alert } from "../components/ui/Alert";
import { LinkButton } from "../components/ui/Button";
import { PageSpinner } from "../components/ui/Spinner";

export function HomePage() {
  const [session, setSession] = createSignal<SessionInfo | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  void apiGet<SessionInfo>("/api/session")
    .then(setSession)
    .catch((err) => setError(err instanceof Error ? err.message : "Could not load session."));

  return (
    <AppShell user={session()?.user ?? null} active="overview">
      <Show
        when={session()}
        fallback={
          <Show when={error()} fallback={<PageSpinner />}>
            {(message) => <Alert variant="error">{message()}</Alert>}
          </Show>
        }
      >
        {(info) => (
          <>
            <section class="flex flex-col gap-4">
              <div class="flex flex-col gap-2">
                <p class="font-mono text-mono-sm text-ink-secondary">
                  Cloudflare Workers · MCP Bridge
                </p>
                <div class="flex flex-col gap-1">
                  <h1 class="text-balance font-headline text-headline-lg text-ink-primary">
                    Use Overleaf from your MCP client with one shared URL
                  </h1>
                  <p class="max-w-prose text-pretty font-body text-body-md text-ink-secondary">
                    Automatic OAuth 2.1, tracked-changes-aware edits through Overleaf's real-time
                    web API, and one private Overleaf connection per user.
                  </p>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <Show
                  when={info().user}
                  fallback={
                    <Show
                      when={info().githubConfigured}
                      fallback={
                        <Alert variant="warning">
                          GitHub sign-in is not configured on this server yet.
                        </Alert>
                      }
                    >
                      <LinkButton href="/login/github?next=%2Fconsole" rel="external">
                        Sign in with GitHub
                      </LinkButton>
                    </Show>
                  }
                >
                  <LinkButton href="/console">Open console</LinkButton>
                  <LinkButton href="/console/connect" variant="secondary">
                    Connect Overleaf
                  </LinkButton>
                </Show>
              </div>
            </section>

            <EndpointCard url={info().mcpResource} />

            <section class="flex items-center gap-2 rounded-md border border-border bg-surface-elevated px-4 py-4">
              <Icon name="info" class="h-4 w-4 shrink-0 text-ink-secondary" />
              <p class="font-body text-body-sm text-ink-body">
                Overleaf does not offer third-party OAuth; this service never asks for your
                Overleaf password or proxies Overleaf's login page.
              </p>
            </section>
          </>
        )}
      </Show>
    </AppShell>
  );
}

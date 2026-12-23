import { createSignal, Show } from "solid-js";
import { apiGet, type SessionInfo } from "../api";
import { AppShell } from "../components/layout/AppShell";
import { Logo } from "../components/brand/Logo";
import { EndpointCard } from "../components/EndpointCard";
import { Alert } from "../components/ui/Alert";
import { LinkButton } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { PageSpinner } from "../components/ui/Spinner";

const STEPS = [
  {
    number: "01 /",
    title: "Sign in",
    body: "GitHub identifies your account. It is not your Overleaf login.",
  },
  {
    number: "02 /",
    title: "Connect Overleaf",
    body: "Paste your Overleaf session cookie once. Step-by-step instructions included.",
  },
  {
    number: "03 /",
    title: "Add the URL",
    body: "Paste the MCP endpoint into your client. OAuth discovery is automatic.",
  },
];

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
            <section class="flex flex-col gap-6 border-b border-outline pb-8 md:pb-12">
              <div class="flex flex-col gap-3">
                <div class="flex items-center gap-3">
                  <Logo class="h-10 w-10 shrink-0" />
                  <span class="font-mono text-label uppercase tracking-wide text-dim">
                    Cloudflare Workers · MCP Bridge
                  </span>
                </div>
                <h1 class="max-w-2xl text-balance font-display text-page-title font-medium tracking-tight text-ink md:text-page-title-lg">
                  Use Overleaf from your MCP client with one shared URL
                </h1>
                <p class="max-w-prose text-pretty text-body text-muted">
                  Automatic OAuth 2.1, tracked-changes-aware edits through Overleaf's real-time web
                  API, and one private Overleaf connection per user.
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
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

            <section aria-label="Setup steps" class="grid grid-cols-1 items-stretch gap-4 md:grid-cols-3">
              {STEPS.map((step) => (
                <Card class="h-full">
                  <span class="font-mono text-label tabular-nums text-dim">{step.number}</span>
                  <h2 class="text-body font-medium text-ink">{step.title}</h2>
                  <p class="text-pretty text-body text-muted">{step.body}</p>
                </Card>
              ))}
            </section>

            <EndpointCard url={info().mcpResource} />

            <Alert variant="info">
              Overleaf does not offer third-party OAuth; this service never asks for your Overleaf
              password or proxies Overleaf's login page.
            </Alert>
          </>
        )}
      </Show>
    </AppShell>
  );
}

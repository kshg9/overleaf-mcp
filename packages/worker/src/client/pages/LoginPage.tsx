import { createSignal, Show } from "solid-js";
import { apiGet, safeLocalNext, type SessionInfo } from "../api";
import { AppShell } from "../components/layout/AppShell";
import { PageHeading } from "../components/layout/PageHeading";
import { Alert } from "../components/ui/Alert";
import { LinkButton } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { PageSpinner } from "../components/ui/Spinner";

export function LoginPage() {
  const [session, setSession] = createSignal<SessionInfo | null>(null);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  void apiGet<SessionInfo>("/api/session")
    .then(setSession)
    .catch((err) => setLoadError(err instanceof Error ? err.message : "Could not load session."));

  const params = new URLSearchParams(window.location.search);
  const next = safeLocalNext(params.get("next"), "/console");
  const invite = params.get("invite")?.trim() ?? "";
  const error = params.get("error");
  const githubHref = `/login/github?next=${encodeURIComponent(next)}${
    invite ? `&invite=${encodeURIComponent(invite)}` : ""
  }`;

  return (
    <AppShell user={session()?.user ?? null}>
      <PageHeading eyebrow="Account" title="Sign in" />
      <Show
        when={session()}
        fallback={
          <Show when={loadError()} fallback={<PageSpinner />}>
            {(message) => <Alert variant="error">{message()}</Alert>}
          </Show>
        }
      >
        {(info) => (
          <Card class="max-w-xl">
            <Show when={error}>
              <Alert variant="error">{error}</Alert>
            </Show>
            <Show when={invite && !info().user}>
              <Alert variant="info">
                Invite link ready. Sign in with GitHub to activate your account (invite access will
                be applied when you sign in).
              </Alert>
            </Show>
            <p class="text-pretty text-body text-muted">
              Sign in to identify your account before connecting Overleaf and authorizing MCP
              clients.
            </p>
            <Show
              when={info().user}
              fallback={
                <Show
                  when={info().githubConfigured}
                  fallback={
                    <Alert variant="error">
                      GitHub sign-in is not configured on this server. Set GITHUB_CLIENT_ID and
                      GITHUB_CLIENT_SECRET.
                    </Alert>
                  }
                >
                  <LinkButton
                    href={githubHref}
                    rel="external"
                    class="w-full"
                  >
                    Sign in with GitHub
                  </LinkButton>
                  <p class="text-pretty text-label text-dim">
                    GitHub is only used to identify your account on this service. It is not your
                    Overleaf login.
                  </p>
                </Show>
              }
            >
              <Alert variant="success">
                Signed in as {info().user?.email || info().user?.login}.
              </Alert>
              <div class="flex flex-wrap gap-2">
                <LinkButton href="/console">Open console</LinkButton>
                <LinkButton
                  href={githubHref}
                  rel="external"
                  variant="secondary"
                >
                  Use a different account
                </LinkButton>
              </div>
            </Show>
          </Card>
        )}
      </Show>
    </AppShell>
  );
}

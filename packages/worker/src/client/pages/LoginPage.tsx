import { createSignal, Show } from "solid-js";
import { apiGet, safeLocalNext, type SessionInfo } from "../api";
import {
  FocusBanner,
  FocusedFlow,
  FocusHeader,
  FocusLoading,
  QUIET_LINK_CLASS,
} from "../components/focus/FocusedFlow";
import { LinkButton } from "../components/ui/Button";

export interface LoginPreview {
  session: SessionInfo | null;
  loading?: boolean;
  loadError?: string | null;
  next?: string;
  invite?: string;
  error?: string | null;
}

export function LoginPage(props: { preview?: LoginPreview; embedded?: boolean } = {}) {
  const [session, setSession] = createSignal<SessionInfo | null>(props.preview?.session ?? null);
  const [loadError, setLoadError] = createSignal<string | null>(props.preview?.loadError ?? null);
  const [loading, setLoading] = createSignal(props.preview ? (props.preview.loading ?? false) : true);

  if (!props.preview) {
    void apiGet<SessionInfo>("/api/session")
      .then((data) => {
        setSession(data);
        setLoading(false);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : "Could not load session.");
        setLoading(false);
      });
  }

  const search = props.preview ? "" : window.location.search;
  const params = new URLSearchParams(search);
  const next = safeLocalNext(props.preview?.next ?? params.get("next"), "/console");
  const invite = props.preview?.invite ?? params.get("invite")?.trim() ?? "";
  const error = props.preview?.error ?? params.get("error");
  const githubHref = `/login/github?next=${encodeURIComponent(next)}${
    invite ? `&invite=${encodeURIComponent(invite)}` : ""
  }`;

  const meta = () => {
    if (loading()) return "GitHub OAuth · checking session";
    const info = session();
    if (!info) return "GitHub OAuth · console session";
    if (info.user) return `@${info.user.login} · signed in`;
    return info.githubConfigured ? "GitHub OAuth · console session" : "GitHub OAuth · not configured";
  };

  return (
    <FocusedFlow width="auth" embedded={props.embedded}>
      <FocusHeader title="Sign in" meta={meta()} />

      <div class="mt-6 flex w-full flex-col gap-4">
        <Show
          when={!loading()}
          fallback={<FocusLoading />}
        >
          <Show when={loadError()}>
            {(message) => <FocusBanner tone="danger">{message()}</FocusBanner>}
          </Show>

          <Show when={session()}>
            {(info) => (
              <>
                <Show when={error}>
                  <FocusBanner tone="danger">{error}</FocusBanner>
                </Show>
                <Show when={invite && !info().user}>
                  <FocusBanner tone="warning">
                    Invite link ready. Sign in with GitHub to activate your account.
                  </FocusBanner>
                </Show>

                <p class="text-pretty text-ui leading-snug text-muted">
                  Sign in to identify your account before connecting Overleaf and authorizing MCP
                  clients.
                </p>

                <Show
                  when={info().user}
                  fallback={
                    <Show
                      when={info().githubConfigured}
                      fallback={
                        <FocusBanner tone="danger">
                          GitHub sign-in is not configured on this server. Set GITHUB_CLIENT_ID and
                          GITHUB_CLIENT_SECRET.
                        </FocusBanner>
                      }
                    >
                      <LinkButton
                        href={githubHref}
                        rel="external"
                        class="h-10 w-full rounded-md text-ui"
                      >
                        Sign in with GitHub
                      </LinkButton>
                      <p class="text-pretty text-meta leading-snug text-dim">
                        GitHub is only used to identify your account on this service. It is not your
                        Overleaf login.
                      </p>
                    </Show>
                  }
                >
                  <FocusBanner tone="success">
                    Signed in as {info().user?.email || info().user?.login}.
                  </FocusBanner>
                  <LinkButton href="/console" class="h-10 w-full rounded-md text-ui">
                    Open console
                  </LinkButton>
                  <div class="flex items-center text-ui text-dim">
                    <a href={githubHref} rel="external" class={QUIET_LINK_CLASS}>
                      Switch account
                    </a>
                  </div>
                </Show>
              </>
            )}
          </Show>
        </Show>
        <div class="flex items-center justify-between text-ui text-dim">
          <a href="/" class={QUIET_LINK_CLASS}>
            Back to overview
          </a>
          <a href="/console" class="text-ui text-dim transition-colors hover:text-ink">
            Console
          </a>
        </div>
      </div>
    </FocusedFlow>
  );
}

import { createSignal } from "solid-js";
import { apiPost, type User } from "../../api";
import { cx } from "../../utils/cx";
import { Logo } from "../brand/Logo";
import { Button } from "../ui/Button";

export function AppHeader(props: {
  user?: User | null;
  active?: "overview" | "console" | "admin";
}) {
  const [busy, setBusy] = createSignal(false);

  async function logout() {
    if (busy()) return;
    setBusy(true);
    try {
      await apiPost("/api/logout");
      window.location.assign("/");
    } catch {
      setBusy(false);
    }
  }

  const linkClass = (active: boolean) =>
    cx(
      "rounded px-1 py-0.5 text-button transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
      active ? "text-ink" : "text-dim hover:text-ink",
    );

  return (
    <header class="sticky top-0 z-20 border-b border-outline bg-surface/90 backdrop-blur">
      <div class="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-4 py-4 md:px-6">
        <a
          href="/"
          class="inline-flex min-w-0 items-center gap-2 rounded text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        >
          <Logo class="h-7 w-7 shrink-0 rounded" aria-hidden="true" />
          <span class="truncate text-body font-medium">overleaf-mcp</span>
        </a>
        <nav aria-label="Primary navigation" class="flex shrink-0 items-center gap-3 sm:gap-4">
          {props.user ? (
            <>
              <span class="hidden max-w-48 truncate font-mono text-label text-dim md:inline">
                {props.user.email || props.user.login}
              </span>
              <span class="hidden h-4 w-px bg-outline md:inline-block" aria-hidden="true" />
              <a
                href="/"
                aria-current={props.active === "overview" ? "page" : undefined}
                class={linkClass(props.active === "overview")}
              >
                Overview
              </a>
              <a
                href="/console"
                aria-current={props.active === "console" ? "page" : undefined}
                class={linkClass(props.active === "console")}
              >
                Console
              </a>
              {props.user.isAdmin ? (
                <a
                  href="/admin/invites"
                  aria-current={props.active === "admin" ? "page" : undefined}
                  class={linkClass(props.active === "admin")}
                >
                  Invites
                </a>
              ) : null}
              <Button variant="ghost" size="sm" loading={busy()} onClick={logout}>
                Sign out
              </Button>
            </>
          ) : (
            <>
              <a
                href="/"
                aria-current={props.active === "overview" ? "page" : undefined}
                class={linkClass(props.active === "overview")}
              >
                Overview
              </a>
              <a href="/login" class={linkClass(false)}>
                Sign in
              </a>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

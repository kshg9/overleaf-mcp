import { createSignal } from "solid-js";
import { apiPost, type User } from "../../api";
import { cx } from "../../utils/cx";
import { Logo } from "../brand/Logo";
import { Icon } from "../ui/Icon";

function NavLink(props: { href: string; label: string; active: boolean }) {
  return (
    <a
      href={props.href}
      aria-current={props.active ? "page" : undefined}
      class={cx(
        "inline-flex h-7 shrink-0 items-center rounded-sm px-2 font-nav text-nav-link uppercase whitespace-nowrap transition-colors duration-[120ms] ease-out focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent",
        props.active
          ? "bg-white/[0.08] text-ink-body"
          : "text-ink-secondary hover:bg-nav-hover hover:text-ink-body",
      )}
    >
      {props.label}
    </a>
  );
}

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

  const links = () => (
    <>
      <NavLink href="/" label="Overview" active={props.active === "overview"} />
      <NavLink href="/console" label="Console" active={props.active === "console"} />
      {props.user?.isAdmin ? (
        <NavLink href="/admin/invites" label="Invites" active={props.active === "admin"} />
      ) : null}
    </>
  );

  return (
    <header class="sticky top-0 z-30 shrink-0 border-b border-border bg-nav-bg">
      <div class="grid h-14 grid-cols-[1fr_auto_1fr] items-center px-6 md:h-[76px]">
        <a
          href="/"
          class="justify-self-start inline-flex items-center gap-2 rounded-sm px-2 py-1 transition-colors duration-[120ms] ease-out hover:bg-nav-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
        >
          <Logo class="h-6 w-6 shrink-0" />
          <span class="font-nav text-nav-brand text-ink-body whitespace-nowrap">overleaf-mcp</span>
        </a>

        <nav aria-label="Primary navigation" class="justify-self-center hidden items-center gap-1.5 md:flex">
          {links()}
        </nav>

        <div class="justify-self-end flex items-center gap-2">
          {props.user ? (
            <button
              type="button"
              disabled={busy()}
              class="btn-graphite inline-flex h-7 items-center rounded-sm px-2 font-nav text-nav-link uppercase whitespace-nowrap transition-colors duration-[120ms] ease-out focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent active:scale-[0.98] disabled:opacity-50"
              onClick={() => void logout()}
            >
              Sign out
            </button>
          ) : (
            <a
              href="/login"
              class="btn-graphite inline-flex h-7 items-center rounded-sm px-2 font-nav text-nav-link uppercase whitespace-nowrap transition-colors duration-[120ms] ease-out focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent active:scale-[0.98]"
            >
              Sign in
            </a>
          )}
          <a
            href="https://github.com/kshg9/overleaf-mcp"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="GitHub repository"
            class="inline-flex h-7 w-7 items-center justify-center rounded-sm text-ink-secondary transition-colors duration-[120ms] ease-out hover:bg-nav-hover hover:text-ink-body focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          >
            <Icon name="github" class="h-5 w-5" />
          </a>
        </div>
      </div>
      <nav
        aria-label="Primary navigation mobile"
        class="flex items-center gap-1 overflow-x-auto border-t border-border px-4 py-1.5 md:hidden"
      >
        {links()}
      </nav>
    </header>
  );
}

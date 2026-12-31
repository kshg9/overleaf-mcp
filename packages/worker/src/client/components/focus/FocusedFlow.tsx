import type { JSX } from "@solidjs/web";
import { cx } from "../../utils/cx";
import { Logo } from "../brand/Logo";
import { Icon } from "../ui/Icon";
import { Spinner } from "../ui/Spinner";

export type FocusWidth = "connect" | "auth";
export type FocusBannerTone = "success" | "warning" | "danger";

export const QUIET_LINK_CLASS =
  "inline-flex cursor-pointer items-center gap-1 rounded-sm text-ui text-dim underline-offset-4 transition-colors duration-150 hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent";

export function FocusedFlow(props: {
  width: FocusWidth;
  embedded?: boolean;
  note?: string;
  children?: JSX.Element;
}) {
  return (
    <div
      class={cx(
        "grid place-items-center bg-canvas px-6 py-12 text-ink",
        props.embedded ? "min-h-[560px]" : "min-h-dvh",
      )}
    >
      <main
        class={cx(
          "flex w-full flex-col items-start",
          props.width === "connect" ? "focus-connect" : "focus-auth",
        )}
      >
        {props.children}
        <p class="mt-7 flex items-start gap-2 text-meta text-dim">
          <Icon name="shield" class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {props.note ?? "Scoped OAuth 2.1 token on Cloudflare Workers. Revoke anytime."}
          </span>
        </p>
      </main>
    </div>
  );
}

export function FocusHeader(props: { title: string; meta: JSX.Element | string }) {
  return (
    <>
      <div class="mb-5 flex items-center gap-2.5">
        <Logo class="h-8 w-8 shrink-0 rounded-sm" />
        <span class="font-mono text-meta text-dim">overleaf-mcp</span>
      </div>
      <h1 class="text-auth-title text-ink">{props.title}</h1>
      <p class="mt-1 flex max-w-full flex-wrap items-center text-ui text-dim">{props.meta}</p>
    </>
  );
}

export function FocusMeta(props: { leading?: JSX.Element | string; trailing: JSX.Element | string }) {
  return (
    <>
      {props.leading !== undefined && (
        <>
          <span class="font-mono text-muted">{props.leading}</span>
          <span class="mx-1.5 text-dim" aria-hidden="true">
            ·
          </span>
        </>
      )}
      <span>{props.trailing}</span>
    </>
  );
}

export function FocusLoading() {
  return (
    <div class="flex min-h-[38px] items-center py-2" role="status" aria-label="Loading">
      <Spinner class="h-5 w-5 text-dim" />
    </div>
  );
}

export function FocusBanner(props: {
  tone: FocusBannerTone;
  class?: string;
  children?: JSX.Element;
}) {
  const toneClass =
    props.tone === "success"
      ? "craft-banner-success"
      : props.tone === "warning"
        ? "craft-banner-warning"
        : "craft-banner-danger";
  return (
    <div
      role={props.tone === "danger" ? "alert" : "status"}
      class={cx("craft-banner", toneClass, props.class)}
    >
      {props.children}
    </div>
  );
}

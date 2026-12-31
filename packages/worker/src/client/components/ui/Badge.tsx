import type { JSX } from "@solidjs/web";
import { cx } from "../../utils/cx";

export type BadgeVariant = "success" | "error" | "neutral";

const STYLES: Record<BadgeVariant, string> = {
  success: "border-border bg-surface-card text-ink-body",
  error: "border-border bg-surface-card text-ink-body",
  neutral: "border-border bg-surface-card text-ink-secondary",
};

const DOTS: Record<BadgeVariant, string> = {
  success: "bg-status-online",
  error: "bg-status-warning",
  neutral: "bg-ink-dim",
};

export function Badge(props: { variant?: BadgeVariant; children?: JSX.Element }) {
  const variant = () => props.variant ?? "neutral";
  return (
    <span
      role="status"
      class={cx(
        "inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-mono text-mono-xs",
        STYLES[variant()],
      )}
    >
      <span class={cx("h-1.5 w-1.5 rounded-full", DOTS[variant()])} aria-hidden="true" />
      {props.children}
    </span>
  );
}

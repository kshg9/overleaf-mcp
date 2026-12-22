import type { JSX } from "@solidjs/web";
import { cx } from "../../utils/cx";

export type BadgeVariant = "success" | "error" | "neutral";

const STYLES: Record<BadgeVariant, string> = {
  success: "border-outline bg-success-container text-on-success-container",
  error: "border-outline bg-error-container text-on-error-container",
  neutral: "border-outline bg-surface-container text-muted",
};

const DOTS: Record<BadgeVariant, string> = {
  success: "bg-success",
  error: "bg-error",
  neutral: "bg-dim",
};

export function Badge(props: { variant?: BadgeVariant; children?: JSX.Element }) {
  const variant = () => props.variant ?? "neutral";
  return (
    <span
      role="status"
      class={cx(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-label",
        STYLES[variant()],
      )}
    >
      <span class={cx("h-1.5 w-1.5 rounded-full", DOTS[variant()])} aria-hidden="true" />
      {props.children}
    </span>
  );
}

import type { JSX } from "@solidjs/web";
import { cx } from "../../utils/cx";
import { Icon, type IconName } from "./Icon";

export type AlertVariant = "info" | "success" | "warning" | "error";

const STYLES: Record<AlertVariant, string> = {
  info: "border-border bg-surface-elevated text-ink-body",
  success: "border-border bg-surface-elevated text-ink-body",
  warning: "border-border bg-surface-elevated text-ink-body",
  error: "border-ink-dim bg-surface-elevated text-ink-primary",
};

const ICONS: Record<AlertVariant, IconName> = {
  info: "info",
  success: "check",
  warning: "alert",
  error: "alert",
};

export function Alert(props: {
  variant?: AlertVariant;
  title?: string;
  class?: string;
  children?: JSX.Element;
}) {
  const variant = () => props.variant ?? "info";
  return (
    <div
      role={variant() === "error" || variant() === "warning" ? "alert" : "status"}
      class={cx(
        "flex items-start gap-2.5 rounded-md border px-4 py-3 font-body text-body-sm",
        STYLES[variant()],
        props.class,
      )}
    >
      <Icon name={ICONS[variant()]} class="mt-0.5 h-4 w-4 shrink-0 text-ink-secondary" />
      <div class="min-w-0 flex-1">
        {props.title && <p class="font-medium text-ink-primary">{props.title}</p>}
        <div class={cx(props.title && "mt-1", "text-pretty")}>{props.children}</div>
      </div>
    </div>
  );
}

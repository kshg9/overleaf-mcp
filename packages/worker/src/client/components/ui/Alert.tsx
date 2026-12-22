import type { JSX } from "@solidjs/web";
import { cx } from "../../utils/cx";
import { Icon, type IconName } from "./Icon";

export type AlertVariant = "info" | "success" | "warning" | "error";

const STYLES: Record<AlertVariant, string> = {
  info: "border-outline bg-surface-low text-muted",
  success: "border-outline bg-success-container text-on-success-container",
  warning: "border-outline bg-warning-container text-on-warning-container",
  error: "border-error-container bg-error-container text-on-error-container",
};

const ICONS: Record<AlertVariant, IconName> = {
  info: "info",
  success: "check",
  warning: "alert",
  error: "alert",
};

const ICON_COLORS: Record<AlertVariant, string> = {
  info: "text-dim",
  success: "text-success",
  warning: "text-warning",
  error: "text-error",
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
        "flex items-start gap-3 rounded-md border px-4 py-3 text-body",
        STYLES[variant()],
        props.class,
      )}
    >
      <Icon name={ICONS[variant()]} class={cx("mt-0.5 h-4 w-4 shrink-0", ICON_COLORS[variant()])} />
      <div class="min-w-0 flex-1">
        {props.title && <p class="font-medium">{props.title}</p>}
        <div class={cx(props.title && "mt-1", "text-pretty")}>{props.children}</div>
      </div>
    </div>
  );
}

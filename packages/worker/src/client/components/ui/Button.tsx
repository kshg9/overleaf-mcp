import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { cx } from "../../utils/cx";
import { Spinner } from "./Spinner";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

const BASE =
  "inline-flex select-none whitespace-nowrap cursor-pointer items-center justify-center gap-2 rounded-[6px] font-label transition-[color,background-color,border-color,opacity,transform] duration-[120ms] ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-50 disabled:active:scale-100";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "btn-graphite text-ink-primary",
  secondary:
    "border border-border bg-surface-elevated text-ink-body hover:border-ink-dim hover:text-ink-primary",
  ghost: "text-ink-secondary hover:bg-surface-card hover:text-ink-primary",
  danger:
    "border border-border bg-surface-elevated text-ink-body hover:border-ink-dim hover:text-ink-primary",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-7 px-2.5 text-label-sm",
  md: "h-10 px-4 text-label-md",
};

export function buttonClass(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  extra?: string,
): string {
  return cx(BASE, VARIANTS[variant], SIZES[size], extra);
}

export function Button(props: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  class?: string;
  children?: JSX.Element;
  loading?: boolean;
  disabled?: boolean;
  type?: "button" | "submit" | "reset";
  name?: string;
  value?: string;
  title?: string;
  "aria-label"?: string;
  onClick?: (event: MouseEvent & { currentTarget: HTMLButtonElement }) => void;
}) {
  return (
    <button
      type={props.type ?? "button"}
      name={props.name}
      value={props.value}
      title={props.title}
      aria-label={props["aria-label"]}
      aria-busy={props.loading ? "true" : undefined}
      class={buttonClass(props.variant, props.size, props.class)}
      disabled={props.disabled || props.loading}
      onClick={props.onClick}
    >
      <Show when={props.loading}>
        <Spinner class="h-3.5 w-3.5" />
      </Show>
      {props.children}
    </button>
  );
}

export function LinkButton(props: {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  class?: string;
  children?: JSX.Element;
  rel?: string;
  target?: string;
  title?: string;
  "aria-label"?: string;
}) {
  return (
    <a
      href={props.href}
      rel={props.rel}
      target={props.target}
      title={props.title}
      aria-label={props["aria-label"]}
      class={buttonClass(props.variant, props.size, props.class)}
    >
      {props.children}
    </a>
  );
}

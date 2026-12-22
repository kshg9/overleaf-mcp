import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { cx } from "../../utils/cx";
import { Spinner } from "./Spinner";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

const BASE =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-md font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-60";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-primary text-primary-content hover:bg-ink",
  secondary: "border border-outline bg-surface-container text-ink hover:bg-surface-high",
  ghost: "text-muted hover:bg-surface-container hover:text-ink",
  danger:
    "border border-error-container bg-error-container text-on-error-container hover:bg-surface-high",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "px-3 py-1.5 text-button",
  md: "px-4 py-2 text-button",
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

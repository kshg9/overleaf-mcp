import type { JSX } from "@solidjs/web";
import { cx } from "../../utils/cx";

export function Card(props: { class?: string; children?: JSX.Element }) {
  return (
    <section
      class={cx(
        "flex flex-col gap-4 rounded-md border border-outline bg-surface-low p-6",
        props.class,
      )}
    >
      {props.children}
    </section>
  );
}

export function CardHeader(props: { class?: string; children?: JSX.Element }) {
  return (
    <header class={cx("flex flex-wrap items-center justify-between gap-3", props.class)}>
      {props.children}
    </header>
  );
}

export function CardTitle(props: { class?: string; children?: JSX.Element }) {
  return (
    <h2 class={cx("font-display text-card-title font-medium tracking-tight text-ink", props.class)}>
      {props.children}
    </h2>
  );
}

export function CardBody(props: { class?: string; children?: JSX.Element }) {
  return <div class={cx("flex flex-col gap-4", props.class)}>{props.children}</div>;
}

export function CardFooter(props: { class?: string; children?: JSX.Element }) {
  return (
    <footer class={cx("flex flex-wrap items-center gap-2 pt-1", props.class)}>
      {props.children}
    </footer>
  );
}

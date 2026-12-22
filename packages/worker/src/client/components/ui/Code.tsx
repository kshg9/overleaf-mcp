import type { JSX } from "@solidjs/web";
import { cx } from "../../utils/cx";

export function Code(props: { class?: string; children?: JSX.Element }) {
  return (
    <code
      class={cx(
        "rounded bg-surface-container px-1.5 py-0.5 font-mono text-[0.85em] text-ink",
        props.class,
      )}
    >
      {props.children}
    </code>
  );
}

export function CodeBlock(props: { class?: string; children?: JSX.Element }) {
  return (
    <pre
      class={cx(
        "overflow-x-auto rounded-md border border-outline bg-surface-lowest p-4 font-mono text-code leading-5 text-muted",
        props.class,
      )}
    >
      <code>{props.children}</code>
    </pre>
  );
}

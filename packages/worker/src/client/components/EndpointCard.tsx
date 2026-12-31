import { createSignal } from "solid-js";
import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";

export function EndpointCard(props: { url: string; note?: string }) {
  const [copied, setCopied] = createSignal(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(props.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be unavailable; the URL is still selectable.
    }
  }

  return (
    <article class="flex flex-col gap-4 rounded-md border border-border bg-surface-elevated p-6">
      <header class="flex items-baseline justify-between gap-4">
        <h2 class="font-title text-title-md text-ink-primary">MCP endpoint</h2>
        <span class="font-mono text-mono-sm text-ink-secondary tabular-nums">OAuth 2.1</span>
      </header>
      <div class="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
        <input
          class="h-10 min-w-0 flex-1 select-all rounded-[6px] border border-border bg-surface-recessed px-4 font-mono text-mono-md text-ink-primary tabular-nums transition-colors duration-[120ms] ease-out focus:border-ink-secondary focus:outline-none"
          readonly
          value={props.url}
          aria-label="MCP endpoint URL"
        />
        <Button
          variant="primary"
          size="md"
          class="w-full shrink-0 sm:w-[8.5rem]"
          onClick={copy}
          aria-label="Copy MCP endpoint URL"
        >
          <Icon name={copied() ? "check" : "copy"} class="h-4 w-4 text-ink-secondary" />
          <span aria-live="polite">{copied() ? "Copied" : "Copy URL"}</span>
        </Button>
      </div>
      <p class="text-pretty font-body text-body-sm text-ink-secondary">
        {props.note ??
          "Paste this URL into your MCP client. It discovers OAuth automatically; no client ID or secret is needed."}
      </p>
    </article>
  );
}

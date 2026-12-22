import { createSignal } from "solid-js";
import { Button } from "./ui/Button";
import { Card, CardHeader, CardTitle } from "./ui/Card";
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
    <Card>
      <CardHeader>
        <CardTitle>MCP endpoint</CardTitle>
        <span class="font-mono text-label text-dim">OAuth 2.1</span>
      </CardHeader>
      <div class="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
        <input
          class="min-w-0 flex-1 select-all rounded-md border border-outline bg-surface-lowest px-4 py-2 font-mono text-code text-ink transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          readonly
          value={props.url}
          aria-label="MCP endpoint URL"
        />
        <Button variant="secondary" onClick={copy} aria-label="Copy MCP endpoint URL">
          <Icon name="copy" class="h-4 w-4" />
          <span aria-live="polite">{copied() ? "Copied" : "Copy URL"}</span>
        </Button>
      </div>
      <p class="text-pretty text-body text-dim">
        {props.note ??
          "Paste this URL into your MCP client. It discovers OAuth automatically; no client ID or secret is needed."}
      </p>
    </Card>
  );
}

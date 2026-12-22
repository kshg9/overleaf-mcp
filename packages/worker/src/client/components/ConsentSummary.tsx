import { For, Show } from "solid-js";
import type { AuthorizeInfo } from "../api";
import { Alert } from "./ui/Alert";
import { Card } from "./ui/Card";
import { Code } from "./ui/Code";

export function ConsentSummary(props: { info: AuthorizeInfo }) {
  return (
    <Card>
      <div class="flex flex-col gap-3">
        <p class="text-pretty text-body text-muted">
          <Show
            when={props.info.details.clientDomain}
            fallback={<>This app registered itself; its name is not verified.</>}
          >
            Published by{" "}
            <span class="font-medium text-ink">{props.info.details.clientDomain}</span>.
          </Show>
        </p>
        <p class="text-pretty text-body text-muted">
          This app is asking to act on your account through <Code>{props.info.mcpResource}</Code>.
          Access will be sent to{" "}
          <span class="font-medium text-ink">{props.info.details.redirectHost}</span>.
        </p>
        <Show when={props.info.details.redirectIsLoopback}>
          <Alert variant="warning">
            <strong>This sends access to an app on your computer.</strong> Continue only if you
            just started signing in from it.
          </Alert>
        </Show>
      </div>

      <div class="flex flex-col gap-2">
        <h2 class="font-display text-card-title font-medium tracking-tight text-ink">
          Requested permissions
        </h2>
        <ul class="list-disc pl-5 text-body text-muted">
          <For each={props.info.details.scope} fallback={<li>(no scopes)</li>}>
            {(scope) => (
              <li>
                <Code>{scope}</Code>
              </li>
            )}
          </For>
        </ul>
        <p class="text-pretty text-label text-dim">
          The approved scope lets the client use the Overleaf tools available on this service on
          your behalf. You can revoke access by removing the client later.
        </p>
      </div>
    </Card>
  );
}

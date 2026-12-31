import { Show } from "solid-js";
import type { AuthorizeInfo } from "../api";
import { connectionLabel as describeConnection } from "../utils/connection";
import { FocusBanner } from "./focus/FocusedFlow";

export function ConsentSummary(props: { info: AuthorizeInfo }) {
  const connection = () => props.info.connection;
  const connectionLabel = () => describeConnection(connection());

  return (
    <>
      <div class="w-full divide-y divide-outline rounded-md border border-outline bg-surface">
        <div class="flex items-start gap-3 px-3.5 py-3">
          <span class="mt-0.5 shrink-0 rounded-sm border border-outline bg-surface-low px-1.5 py-0.5 font-mono text-micro uppercase text-ink">
            mcp
          </span>
          <div class="min-w-0 text-ui leading-snug text-muted">
            <p>
              Use Overleaf tools via{" "}
              <span class="break-all font-mono text-ink">{props.info.mcpResource}</span>.
            </p>
          </div>
        </div>
        <div class="flex items-center justify-between gap-3 px-3.5 py-2.5 text-meta">
          <span class="shrink-0 text-dim">Overleaf</span>
          <Show
            when={connection()?.state === "connected"}
            fallback={
              <span class="inline-flex min-w-0 items-center gap-1.5 font-mono text-dim">
                <span class="h-1.5 w-1.5 shrink-0 rounded-full border border-dim" aria-hidden="true" />
                <span class="truncate">{connectionLabel()}</span>
              </span>
            }
          >
            <span class="inline-flex min-w-0 items-center gap-1.5 font-mono text-ink">
              <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-ink" aria-hidden="true" />
              <span class="truncate">{connectionLabel()}</span>
            </span>
          </Show>
        </div>
      </div>

      <p class="mt-3 text-meta leading-snug text-dim">
        <Show when={props.info.details.clientDomain} fallback="Unverified client.">
          Published by{" "}
          <span class="font-medium text-muted">{props.info.details.clientDomain}</span>.
        </Show>{" "}
        Access will be sent to{" "}
        <span class="font-medium text-muted">{props.info.details.redirectHost}</span>.
      </p>

      <Show when={props.info.details.redirectIsLoopback}>
        <div class="mt-3">
          <FocusBanner tone="warning">
            <span class="font-medium">This sends access to an app on your computer.</span> Continue
            only if you just started signing in from it.
          </FocusBanner>
        </div>
      </Show>
    </>
  );
}

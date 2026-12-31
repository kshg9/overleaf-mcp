import { Show } from "solid-js";
import { cx } from "../utils/cx";
import { formatWhen, type ConnectionStatus } from "../api";
import { Alert } from "./ui/Alert";
import { Badge } from "./ui/Badge";
import { Button, LinkButton } from "./ui/Button";
import { Card, CardFooter, CardHeader, CardTitle } from "./ui/Card";

export function ConnectionCard(props: {
  connection: ConnectionStatus;
  busy: boolean;
  onDisconnect: () => void;
}) {
  return (
    <Card>
      <CardHeader>
        <div class="flex items-center gap-2">
          <span
            class={cx(
              "h-2 w-2 shrink-0 rounded-full",
              props.connection.state === "connected" && "bg-status-online",
              props.connection.state === "needs_reauth" && "bg-status-warning",
              props.connection.state === "none" && "bg-ink-dim",
            )}
            aria-hidden="true"
          />
          <CardTitle>Overleaf connection</CardTitle>
        </div>
        <Show when={props.connection.state === "connected"}>
          <Badge variant="success">Connected</Badge>
        </Show>
        <Show when={props.connection.state === "needs_reauth"}>
          <Badge variant="error">Reconnect required</Badge>
        </Show>
        <Show when={props.connection.state === "none"}>
          <Badge variant="neutral">Not connected</Badge>
        </Show>
      </CardHeader>

      <Show when={props.connection.state === "connected"}>
        <p class="font-body text-body-sm text-ink-secondary">
          Connected to Overleaf
          <Show when={props.connection.email}>
            {" "}
            as <span class="font-medium text-ink-primary">{props.connection.email}</span>
          </Show>
          .
        </p>
        <dl class="grid grid-cols-1 divide-y divide-border rounded-[6px] border border-border bg-surface-recessed md:grid-cols-3 md:divide-x md:divide-y-0">
          <div class="flex min-w-0 flex-col gap-1 px-4 py-2">
            <dt class="font-mono text-mono-xs uppercase text-ink-secondary">Overleaf user id</dt>
            <dd class="truncate font-mono text-mono-sm tabular-nums text-ink-primary">
              {props.connection.overleafUserId ?? "unknown"}
            </dd>
          </div>
          <div class="flex min-w-0 flex-col gap-1 px-4 py-2">
            <dt class="font-mono text-mono-xs uppercase text-ink-secondary">Host</dt>
            <dd class="truncate font-mono text-mono-sm text-ink-primary">
              {props.connection.baseUrl ?? ""}
            </dd>
          </div>
          <div class="flex min-w-0 flex-col gap-1 px-4 py-2">
            <dt class="font-mono text-mono-xs uppercase text-ink-secondary">Connected at</dt>
            <dd class="truncate font-mono text-mono-sm tabular-nums text-ink-primary">
              {formatWhen(props.connection.savedAt)}
            </dd>
          </div>
        </dl>
        <CardFooter class="gap-2 pt-1">
          <LinkButton href="/console/connect" variant="primary">
            Reconnect with a fresh cookie
          </LinkButton>
          <Button variant="secondary" loading={props.busy} onClick={props.onDisconnect}>
            Disconnect Overleaf
          </Button>
        </CardFooter>
      </Show>

      <Show when={props.connection.state === "needs_reauth"}>
        <Alert variant="error">
          Your stored Overleaf session expired or was rejected. Reconnect to keep using the tools.
        </Alert>
        <Show when={props.connection.reason}>
          <p class="text-ui text-ink-secondary">{props.connection.reason}</p>
        </Show>
        <CardFooter class="gap-2 pt-1">
          <LinkButton href="/console/connect" variant="primary">
            Reconnect Overleaf
          </LinkButton>
          <Button variant="secondary" loading={props.busy} onClick={props.onDisconnect}>
            Remove stored credential
          </Button>
        </CardFooter>
      </Show>

      <Show when={props.connection.state === "none"}>
        <Alert variant="warning">
          No Overleaf account is connected yet. Tools return <code>NO_OVERLEAF_CONNECTION</code>{" "}
          until you connect one.
        </Alert>
        <CardFooter>
          <LinkButton href="/console/connect" variant="primary">
            Connect Overleaf
          </LinkButton>
        </CardFooter>
      </Show>
    </Card>
  );
}

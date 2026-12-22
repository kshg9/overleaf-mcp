import { Show } from "solid-js";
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
        <CardTitle>Overleaf connection</CardTitle>
        <Show when={props.connection.state === "connected"}>
          <Badge variant="success">Connected</Badge>
        </Show>
        <Show when={props.connection.state === "needs_reauth"}>
          <Badge variant="error">Needs reconnect</Badge>
        </Show>
        <Show when={props.connection.state === "none"}>
          <Badge variant="neutral">Not connected</Badge>
        </Show>
      </CardHeader>

      <Show when={props.connection.state === "connected"}>
        <p class="text-body text-muted">
          Connected to Overleaf
          <Show when={props.connection.email}>
            {" "}
            as <span class="font-medium text-ink">{props.connection.email}</span>
          </Show>
          .
        </p>
        <dl class="grid grid-cols-1 gap-4 rounded-md border border-outline bg-surface-lowest p-4 sm:grid-cols-3">
          <div class="flex min-w-0 flex-col gap-1">
            <dt class="font-mono text-label text-dim">Overleaf user id</dt>
            <dd class="break-all font-mono text-code tabular-nums text-ink">
              {props.connection.overleafUserId ?? "unknown"}
            </dd>
          </div>
          <div class="flex min-w-0 flex-col gap-1">
            <dt class="font-mono text-label text-dim">Host</dt>
            <dd class="break-all font-mono text-code text-ink">
              {props.connection.baseUrl ?? ""}
            </dd>
          </div>
          <div class="flex min-w-0 flex-col gap-1">
            <dt class="font-mono text-label text-dim">Connected at</dt>
            <dd class="font-mono text-code tabular-nums text-ink">
              {formatWhen(props.connection.savedAt)}
            </dd>
          </div>
        </dl>
        <CardFooter>
          <LinkButton href="/console/connect" variant="secondary">
            Reconnect with a fresh cookie
          </LinkButton>
          <Button variant="danger" loading={props.busy} onClick={props.onDisconnect}>
            Disconnect Overleaf
          </Button>
        </CardFooter>
      </Show>

      <Show when={props.connection.state === "needs_reauth"}>
        <Alert variant="error">
          Your stored Overleaf session expired or was rejected. Reconnect to keep using the tools.
        </Alert>
        <Show when={props.connection.reason}>
          <p class="text-label text-dim">{props.connection.reason}</p>
        </Show>
        <CardFooter>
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

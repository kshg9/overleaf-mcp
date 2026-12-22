import { For, Show } from "solid-js";
import type { AuthorizeInfo, ConnectionStatus } from "../api";
import { CookieConnectForm } from "./CookieConnectForm";
import { CookieGuide } from "./CookieGuide";
import { Alert } from "./ui/Alert";
import { Button, LinkButton } from "./ui/Button";
import { Card } from "./ui/Card";

function HiddenConsentFields(props: { info: AuthorizeInfo }) {
  return (
    <>
      <input type="hidden" name="handle" value={props.info.handle} />
      <input type="hidden" name="csrf" value={props.info.csrf} />
      <For each={props.info.details.scope}>
        {(scope) => <input type="hidden" name="scope" value={scope} />}
      </For>
    </>
  );
}

export function ConsentActions(props: {
  info: AuthorizeInfo;
  onConnected: (connection: ConnectionStatus) => void;
}) {
  return (
    <Show
      when={props.info.user}
      fallback={
        <Card>
          <Show
            when={props.info.githubConfigured}
            fallback={
              <Alert variant="error">
                GitHub sign-in is not configured on this server, so consent cannot be granted.
              </Alert>
            }
          >
            <LinkButton
              href={`/login/github?next=${encodeURIComponent(props.info.authorizePath)}`}
              rel="external"
              class="w-full"
            >
              Sign in with GitHub and continue
            </LinkButton>
            <form method="post" action="/authorize">
              <HiddenConsentFields info={props.info} />
              <Button type="submit" name="decision" value="deny" variant="secondary" class="w-full">
                Deny
              </Button>
            </form>
          </Show>
        </Card>
      }
    >
      <Card>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-body text-muted">
            Signed in as{" "}
            <span class="font-medium text-ink">
              {props.info.user?.email || props.info.user?.login}
            </span>
          </span>
          <div class="flex flex-wrap gap-3 text-label">
            <a
              class="rounded text-dim transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              href={`/login/github?next=${encodeURIComponent(props.info.authorizePath)}`}
              rel="external"
            >
              Use a different account
            </a>
            <a
              class="rounded text-dim transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              href="/console"
            >
              Open console
            </a>
          </div>
        </div>

        <Show when={props.info.connection?.state === "connected"}>
          <Alert variant="success">
            Your Overleaf account is connected
            <Show when={props.info.connection?.email}>
              {" "}
              as <span class="font-medium">{props.info.connection?.email}</span>
            </Show>
            .
          </Alert>
        </Show>

        <Show when={props.info.connection?.state !== "connected"}>
          <Alert variant="warning">
            <strong>Connect Overleaf first.</strong> Your GitHub sign-in is not an Overleaf login.
            Paste your cookie below, or approve now and connect later in the console.
          </Alert>
          <details class="group rounded-md border border-outline bg-surface-lowest p-4" open>
            <summary class="flex cursor-pointer list-none items-center justify-between gap-2 text-body font-medium text-ink">
              Connect your Overleaf account
              <span class="text-dim transition-transform group-open:rotate-180" aria-hidden="true">
                ▾
              </span>
            </summary>
            <div class="mt-4 flex flex-col gap-6">
              <CookieGuide />
              <CookieConnectForm
                onConnected={props.onConnected}
                submitLabel="Validate cookie and continue"
              />
            </div>
          </details>
        </Show>

        <form method="post" action="/authorize" class="flex flex-col gap-3">
          <HiddenConsentFields info={props.info} />
          <div class="flex flex-wrap gap-2">
            <Button type="submit" name="decision" value="approve">
              Approve access
            </Button>
            <Button type="submit" name="decision" value="deny" variant="secondary">
              Deny
            </Button>
          </div>
        </form>
      </Card>
    </Show>
  );
}

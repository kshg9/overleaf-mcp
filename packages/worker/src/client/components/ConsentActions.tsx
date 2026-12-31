import { For, Show } from "solid-js";
import type { AuthorizeInfo, ConnectionStatus } from "../api";
import { previewConnection as makePreviewConnection } from "../utils/connection";
import { CookieConnectForm } from "./CookieConnectForm";
import { CookieGuide } from "./CookieGuide";
import { FocusBanner, QUIET_LINK_CLASS } from "./focus/FocusedFlow";
import { Button, LinkButton } from "./ui/Button";
import { Icon } from "./ui/Icon";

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
  preview?: boolean;
  previewConnection?: ConnectionStatus;
}) {
  const previewConnection = (): ConnectionStatus =>
    props.previewConnection ?? makePreviewConnection(props.info.user?.email ?? undefined);

  const isConnected = () => props.info.connection?.state === "connected";
  const needsReauth = () => props.info.connection?.state === "needs_reauth";
  const authorizePath = encodeURIComponent(props.info.authorizePath);
  const switchHref = `/login/github?next=${authorizePath}`;

  return (
    <Show
      when={props.info.user}
      fallback={
        <div class="flex flex-col gap-4">
          <Show
            when={props.info.githubConfigured}
            fallback={
              <FocusBanner tone="danger">
                GitHub sign-in is not configured on this server, so consent cannot be granted.
              </FocusBanner>
            }
          >
            <LinkButton href={switchHref} rel="external" class="h-10 w-full rounded-md text-ui">
              Continue with GitHub
            </LinkButton>
          </Show>
          <form
            method="post"
            action="/authorize"
            class="flex w-full items-center justify-between text-ui text-dim"
            onSubmit={(event) => {
              if (props.preview) event.preventDefault();
            }}
          >
            <HiddenConsentFields info={props.info} />
            <button type="submit" name="decision" value="deny" class={QUIET_LINK_CLASS}>
              Deny
            </button>
            <a href="/console" class="text-ui text-dim transition-colors hover:text-ink">
              Console
            </a>
          </form>
        </div>
      }
    >
      <div class="flex flex-col gap-5">
        <Show when={!isConnected()}>
          <Show when={needsReauth()}>
            <FocusBanner tone="danger">
              Your Overleaf session expired or was rejected. Connect again now, or after approving
              in the console.
            </FocusBanner>
          </Show>
          <Show when={!needsReauth()}>
            <FocusBanner tone="warning">
              No Overleaf connection yet. Connect now, or approve and connect later in the console.
            </FocusBanner>
          </Show>

          <details class="group">
            <summary class="flex cursor-pointer list-none items-center justify-between gap-2 rounded-sm px-1 py-1 text-mono-sm text-dim transition-colors hover:text-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent">
              <span>Connect your Overleaf account</span>
              <Icon
                name="chevron-down"
                class="h-3.5 w-3.5 transition-transform duration-150 group-open:rotate-180"
              />
            </summary>
            <div class="craft-panel mt-3 flex flex-col gap-5 p-4">
              <CookieGuide />
              <CookieConnectForm
                onConnected={props.onConnected}
                submitLabel="Validate cookie"
                preview={
                  props.preview
                    ? { connection: previewConnection(), initialError: null }
                    : undefined
                }
              />
            </div>
          </details>
        </Show>

        <form
          method="post"
          action="/authorize"
          class="flex flex-col gap-4"
          onSubmit={(event) => {
            if (props.preview) event.preventDefault();
          }}
        >
          <HiddenConsentFields info={props.info} />
          <Button
            type="submit"
            name="decision"
            value="approve"
            class="h-10 w-full rounded-md text-ui"
          >
            <Icon name="check" class="h-4 w-4" />
            Approve connection
          </Button>
          <div class="flex w-full items-center justify-between text-ui text-dim">
            <div class="flex items-center gap-2">
              <button type="submit" name="decision" value="deny" class={QUIET_LINK_CLASS}>
                Deny
              </button>
              <span class="text-dim/50" aria-hidden="true">
                ·
              </span>
              <a href={switchHref} rel="external" class={QUIET_LINK_CLASS}>
                Switch account
              </a>
            </div>
            <a href="/console" class="text-ui text-dim transition-colors hover:text-ink">
              Console
            </a>
          </div>
        </form>
      </div>
    </Show>
  );
}

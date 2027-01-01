import { createSignal, For, Show } from "solid-js";
import {
  ApiError,
  apiGet,
  apiPost,
  type AdminInvite,
  type AdminInvitesData,
} from "../api";
import { AppShell } from "../components/layout/AppShell";
import { PageHeading } from "../components/layout/PageHeading";
import { Alert } from "../components/ui/Alert";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Icon } from "../components/ui/Icon";
import { RollingNumber } from "../components/ui/RollingNumber";
import { PageSpinner } from "../components/ui/Spinner";

function formatShortDate(iso: string | null): string {
  if (!iso) return "never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function AdminInvitesPage() {
  const [data, setData] = createSignal<AdminInvitesData | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [label, setLabel] = createSignal("");
  const [maxUses, setMaxUses] = createSignal("1");
  const [expiresIn, setExpiresIn] = createSignal("7d");
  const [creating, setCreating] = createSignal(false);
  const [busyId, setBusyId] = createSignal<string | null>(null);
  const [copiedId, setCopiedId] = createSignal<string | null>(null);

  async function load() {
    try {
      setData(await apiGet<AdminInvitesData>("/api/admin/invites"));
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        window.location.assign("/login?next=%2Fadmin%2Finvites");
        return;
      }
      setError(err instanceof Error ? err.message : "Could not load invite links.");
    }
  }
  void load();

  async function handleCreate(event: SubmitEvent) {
    event.preventDefault();
    if (creating()) return;
    setCreating(true);
    setError(null);
    try {
      const parsedUses = maxUses() === "unlimited" ? "unlimited" : Number.parseInt(maxUses(), 10);
      await apiPost("/api/admin/invites", {
        label: label().trim(),
        maxUses: parsedUses,
        expiresIn: expiresIn(),
      });
      setLabel("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create invite link.");
    } finally {
      setCreating(false);
    }
  }

  async function handleRevokeInvite(id: string) {
    if (busyId()) return;
    setBusyId(id);
    setError(null);
    try {
      await apiPost(`/api/admin/invites/${encodeURIComponent(id)}/revoke`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not revoke invite.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevokeUser(id: string, login: string) {
    if (busyId()) return;
    if (
      !window.confirm(
        `Remove ${login}? Their console sessions, Overleaf cookie, and MCP tokens will stop working immediately.`,
      )
    ) {
      return;
    }
    setBusyId(`user:${id}`);
    setError(null);
    try {
      await apiPost(`/api/admin/users/${encodeURIComponent(id)}/revoke`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove user.");
    } finally {
      setBusyId(null);
    }
  }

  async function copyUrl(invite: AdminInvite, origin: string) {
    if (!invite.token) return;
    const url = `${origin}/invite/${invite.token}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(invite.id);
      setTimeout(() => {
        if (copiedId() === invite.id) setCopiedId(null);
      }, 1600);
    } catch {
      setError("Could not copy link to clipboard.");
    }
  }

  const activeCount = () => data()?.invites.filter((i) => i.status === "active").length ?? 0;
  const redeemedCount = () => data()?.invites.filter((i) => i.status === "redeemed").length ?? 0;

  return (
    <AppShell user={data()?.user ?? null} active="admin">
      <PageHeading
        eyebrow="Admin · Access Control"
        title="Invite links"
        description="Generate single-use or time-limited invite links for friends to join this hosted instance."
      />

      <Show
        when={data()}
        fallback={
          <Show when={error()} fallback={<PageSpinner />}>
            {(message) => <Alert variant="error">{message()}</Alert>}
          </Show>
        }
      >
        {(current) => (
          <>
            <Show when={error()}>
              <Alert variant="error">{error()}</Alert>
            </Show>

            <article class="flex flex-col gap-4 rounded-md border border-border bg-surface-elevated p-6">
              <header class="flex items-baseline justify-between gap-4">
                <h2 class="font-title text-title-md text-ink-primary">Create invite link</h2>
                <span class="font-mono text-mono-sm text-ink-secondary">GitHub OAuth gate</span>
              </header>
              <form class="flex flex-col gap-4" onSubmit={handleCreate}>
                <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <label class="flex flex-col gap-2">
                    <span class="font-label text-label-sm text-ink-body">Label</span>
                    <input
                      type="text"
                      value={label()}
                      onInput={(e) => setLabel(e.currentTarget.value)}
                      placeholder="e.g. Alex · Thesis"
                      class="h-10 w-full rounded-[6px] border border-border bg-surface-recessed px-4 font-body text-body-md text-ink-primary placeholder:text-ink-secondary transition-colors duration-[120ms] ease-out focus:border-ink-secondary focus:outline-none"
                    />
                  </label>

                  <label class="flex flex-col gap-2">
                    <span class="font-label text-label-sm text-ink-body">Max uses</span>
                    <select
                      value={maxUses()}
                      onChange={(e) => setMaxUses(e.currentTarget.value)}
                      class="h-10 w-full rounded-[6px] border border-border bg-surface-recessed px-4 font-mono text-mono-md text-ink-primary transition-colors duration-[120ms] ease-out focus:border-ink-secondary focus:outline-none"
                    >
                      <option value="1">1 use (single-use)</option>
                      <option value="5">5 uses</option>
                      <option value="10">10 uses</option>
                      <option value="unlimited">Unlimited</option>
                    </select>
                  </label>

                  <label class="flex flex-col gap-2">
                    <span class="font-label text-label-sm text-ink-body">Expires in</span>
                    <select
                      value={expiresIn()}
                      onChange={(e) => setExpiresIn(e.currentTarget.value)}
                      class="h-10 w-full rounded-[6px] border border-border bg-surface-recessed px-4 font-mono text-mono-md text-ink-primary transition-colors duration-[120ms] ease-out focus:border-ink-secondary focus:outline-none"
                    >
                      <option value="7d">7 days</option>
                      <option value="24h">24 hours</option>
                    </select>
                  </label>
                </div>

                <footer class="flex flex-col justify-between gap-4 pt-1 sm:flex-row sm:items-center">
                  <p class="font-body text-body-sm text-ink-secondary">
                    Recipients sign in with GitHub, then connect their own Overleaf cookie.
                  </p>
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    loading={creating()}
                    class="shrink-0"
                  >
                    Generate invite link
                  </Button>
                </footer>
              </form>
            </article>

            <article class="overflow-hidden rounded-md border border-border bg-surface-elevated">
              <header class="flex items-baseline justify-between gap-4 border-b border-border px-6 py-4">
                <h2 class="font-title text-title-md text-ink-primary">Issued links</h2>
                <span class="font-mono text-mono-sm text-ink-secondary tabular-nums">
                  <RollingNumber value={activeCount()} duration={420} /> active ·{" "}
                  <RollingNumber value={redeemedCount()} duration={420} /> redeemed
                </span>
              </header>

              <Show
                when={current().invites.length > 0}
                fallback={
                  <div class="px-6 py-8 text-center">
                    <p class="font-body text-body-sm text-ink-secondary">
                      No invite links yet. Generate one above to invite a friend.
                    </p>
                  </div>
                }
              >
                <div class="divide-y divide-border">
                  <For each={current().invites}>
                    {(invite) => {
                      const isActive = () => invite.status === "active";
                      const url = () =>
                        invite.token ? `${current().origin}/invite/${invite.token}` : null;
                      const usageText = () =>
                        invite.maxUses === null
                          ? `${invite.uses} used (unlimited)`
                          : `${invite.uses} / ${invite.maxUses} used`;
                      const timeText = () =>
                        invite.status === "redeemed"
                          ? `redeemed ${formatShortDate(invite.usedAt)}`
                          : `expires ${formatShortDate(invite.expiresAt)}`;

                      return (
                        <div class="flex flex-col justify-between gap-4 px-6 py-4 sm:flex-row sm:items-center">
                          <div class="flex min-w-0 flex-col gap-1">
                            <div class="flex flex-wrap items-center gap-2">
                              <span
                                class={`font-label text-label-md ${
                                  isActive() ? "text-ink-primary" : "text-ink-secondary"
                                }`}
                              >
                                {invite.label}
                              </span>
                              <Badge variant={isActive() ? "success" : "neutral"}>
                                {isActive() ? "Active" : "Redeemed"}
                              </Badge>
                            </div>
                            <Show when={url()}>
                              {(inviteUrl) => (
                                <p class="break-all font-mono text-mono-sm text-ink-secondary">
                                  {inviteUrl()}
                                </p>
                              )}
                            </Show>
                            <p class="font-mono text-mono-sm text-ink-secondary tabular-nums">
                              {usageText()} · {timeText()}
                            </p>
                          </div>

                          <div class="flex shrink-0 items-center gap-2">
                            <Show when={isActive() && url()}>
                              <Button
                                variant="secondary"
                                size="sm"
                                class="w-[6.5rem]"
                                onClick={() => void copyUrl(invite, current().origin)}
                              >
                                <Icon
                                  name={copiedId() === invite.id ? "check" : "copy"}
                                  class="h-3.5 w-3.5"
                                />
                                {copiedId() === invite.id ? "Copied" : "Copy"}
                              </Button>
                            </Show>
                            <Button
                              variant={isActive() ? "primary" : "secondary"}
                              size="sm"
                              loading={busyId() === invite.id}
                              onClick={() => void handleRevokeInvite(invite.id)}
                            >
                              {isActive() ? "Revoke" : "Remove"}
                            </Button>
                          </div>
                        </div>
                      );
                    }}
                  </For>
                </div>
              </Show>
            </article>

            <article class="overflow-hidden rounded-md border border-border bg-surface-elevated">
              <header class="flex items-baseline justify-between gap-4 border-b border-border px-6 py-4">
                <h2 class="font-title text-title-md text-ink-primary">Registered users</h2>
                <span class="font-mono text-mono-sm text-ink-secondary tabular-nums">
                  <RollingNumber value={current().users.length} duration={420} />
                  {current().maxUsers ? ` / ${current().maxUsers}` : ""} users
                </span>
              </header>

              <div class="overflow-x-auto">
                <table class="w-full min-w-[640px] border-collapse text-left">
                  <thead>
                    <tr class="border-b border-border">
                      <th class="px-6 py-2 font-mono text-mono-xs uppercase text-ink-secondary">
                        GitHub login
                      </th>
                      <th class="px-6 py-2 font-mono text-mono-xs uppercase text-ink-secondary">
                        Email
                      </th>
                      <th class="px-6 py-2 font-mono text-mono-xs uppercase text-ink-secondary">
                        Joined
                      </th>
                      <th class="px-6 py-2 text-right font-mono text-mono-xs uppercase text-ink-secondary">
                        Access
                      </th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-border">
                    <For each={current().users}>
                      {(member) => {
                        const isSelf = () => member.id === current().user.id;
                        return (
                          <tr class="transition-colors duration-[120ms] ease-out hover:bg-surface-card">
                            <td class="px-6 py-4">
                              <span class="font-label text-label-md text-ink-primary">
                                {member.login}
                              </span>
                            </td>
                            <td class="px-6 py-4 font-mono text-mono-sm text-ink-secondary">
                              {member.email || "no email"}
                            </td>
                            <td class="px-6 py-4 font-mono text-mono-sm tabular-nums text-ink-secondary">
                              {formatShortDate(member.createdAt)}
                            </td>
                            <td class="px-6 py-4 text-right">
                              <Show
                                when={isSelf()}
                                fallback={
                                  <Button
                                    variant="primary"
                                    size="md"
                                    class="btn-h-9"
                                    loading={busyId() === `user:${member.id}`}
                                    onClick={() => void handleRevokeUser(member.id, member.login)}
                                  >
                                    Remove access
                                  </Button>
                                }
                              >
                                <span class="inline-flex items-center rounded-sm border border-border bg-surface-card px-2 py-0.5 font-mono text-mono-xs uppercase text-ink-secondary">
                                  Owner
                                </span>
                              </Show>
                            </td>
                          </tr>
                        );
                      }}
                    </For>
                  </tbody>
                </table>
              </div>
            </article>
          </>
        )}
      </Show>
    </AppShell>
  );
}

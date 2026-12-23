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
import { Card, CardFooter, CardHeader, CardTitle } from "../components/ui/Card";
import { Icon } from "../components/ui/Icon";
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
    if (!window.confirm(`Remove ${login}? Their console sessions, Overleaf cookie, and MCP tokens will stop working immediately.`)) {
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

            <form onSubmit={handleCreate}>
              <Card>
                <CardHeader>
                  <CardTitle>Create invite link</CardTitle>
                  <span class="font-mono text-label text-dim">GitHub OAuth gate</span>
                </CardHeader>

                <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <label class="flex flex-col gap-1.5">
                    <span class="text-label font-medium text-muted">Label</span>
                    <input
                      type="text"
                      value={label()}
                      onInput={(e) => setLabel(e.currentTarget.value)}
                      placeholder="e.g. Alex · Thesis"
                      class="w-full rounded border border-outline bg-surface-lowest px-3 py-2 text-body text-ink placeholder:text-dim focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label class="flex flex-col gap-1.5">
                    <span class="text-label font-medium text-muted">Max uses</span>
                    <select
                      value={maxUses()}
                      onChange={(e) => setMaxUses(e.currentTarget.value)}
                      class="w-full rounded border border-outline bg-surface-lowest px-3 py-2 font-mono text-body text-ink focus:border-primary focus:outline-none"
                    >
                      <option value="1">1 use (single-use)</option>
                      <option value="5">5 uses</option>
                      <option value="10">10 uses</option>
                      <option value="unlimited">Unlimited</option>
                    </select>
                  </label>

                  <label class="flex flex-col gap-1.5">
                    <span class="text-label font-medium text-muted">Expires in</span>
                    <select
                      value={expiresIn()}
                      onChange={(e) => setExpiresIn(e.currentTarget.value)}
                      class="w-full rounded border border-outline bg-surface-lowest px-3 py-2 font-mono text-body text-ink focus:border-primary focus:outline-none"
                    >
                      <option value="7d">7 days</option>
                      <option value="24h">24 hours</option>
                    </select>
                  </label>
                </div>

                <CardFooter class="justify-between">
                  <span class="text-label text-dim">
                    Recipients sign in with GitHub, then connect their own Overleaf cookie.
                  </span>
                  <Button type="submit" loading={creating()} class="w-full sm:w-auto">
                    Generate invite link
                  </Button>
                </CardFooter>
              </Card>
            </form>

            <Card>
              <CardHeader>
                <CardTitle>Issued links</CardTitle>
                <span class="font-mono text-label text-dim tabular-nums">
                  {activeCount()} active · {redeemedCount()} redeemed
                </span>
              </CardHeader>

              <Show
                when={current().invites.length > 0}
                fallback={
                  <p class="py-4 text-center text-body text-dim">
                    No invite links yet. Generate one above to invite a friend.
                  </p>
                }
              >
                <div class="divide-y divide-outline rounded border border-outline bg-surface-lowest">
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
                        <div class="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center">
                          <div class="flex min-w-0 flex-col gap-1">
                            <div class="flex flex-wrap items-center gap-2">
                              <span
                                class={
                                  isActive()
                                    ? "text-body font-medium text-ink"
                                    : "text-body font-medium text-muted"
                                }
                              >
                                {invite.label}
                              </span>
                              <Badge variant={isActive() ? "success" : "neutral"}>
                                {isActive() ? "Active" : "Redeemed"}
                              </Badge>
                            </div>
                            <Show when={url()}>
                              {(inviteUrl) => (
                                <p class="break-all font-mono text-label text-muted">
                                  {inviteUrl()}
                                </p>
                              )}
                            </Show>
                            <p class="font-mono text-label text-dim tabular-nums">
                              {usageText()} · {timeText()}
                            </p>
                          </div>

                          <div class="flex shrink-0 items-center gap-2">
                            <Show when={isActive() && url()}>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => void copyUrl(invite, current().origin)}
                              >
                                <Icon name={copiedId() === invite.id ? "check" : "copy"} class="h-3.5 w-3.5" />
                                {copiedId() === invite.id ? "Copied" : "Copy"}
                              </Button>
                            </Show>
                            <Button
                              variant={isActive() ? "danger" : "secondary"}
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
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Registered users</CardTitle>
                <span class="font-mono text-label text-dim tabular-nums">
                  {current().users.length}
                  {current().maxUsers ? ` / ${current().maxUsers}` : ""} users
                </span>
              </CardHeader>

              <div class="divide-y divide-outline rounded border border-outline bg-surface-lowest">
                <For each={current().users}>
                  {(member) => {
                    const isSelf = () => member.id === current().user.id;
                    return (
                      <div class="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                        <div class="flex min-w-0 flex-col gap-0.5">
                          <div class="flex items-center gap-2">
                            <span class="text-body font-medium text-ink">{member.login}</span>
                            <Show when={isSelf()}>
                              <Badge variant="neutral">Owner</Badge>
                            </Show>
                          </div>
                          <p class="font-mono text-label text-dim tabular-nums">
                            {member.email || "no email"} · joined {formatShortDate(member.createdAt)}
                          </p>
                        </div>
                        <Show when={!isSelf()}>
                          <Button
                            variant="danger"
                            size="sm"
                            loading={busyId() === `user:${member.id}`}
                            onClick={() => void handleRevokeUser(member.id, member.login)}
                          >
                            Remove access
                          </Button>
                        </Show>
                      </div>
                    );
                  }}
                </For>
              </div>
            </Card>
          </>
        )}
      </Show>
    </AppShell>
  );
}

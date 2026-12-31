// Admin-only routes for managing invite links and registered users.
// Access is gated to the instance owner (ADMIN_GITHUB_ID or ADMIN_GITHUB_LOGIN).

import { errorPage, spaResponse } from "./html";
import { jsonError, readJsonObject, requireValidOrigin, unauthorizedError } from "./http";
import {
  createInvite,
  isAdminIdentity,
  isInviteOnly,
  listInvites,
  maxUsersLimit,
  revokeInvite,
  type InviteExpiryPreset,
} from "./invites";
import { jsonResponse, redirectResponse } from "./responses";
import { getSessionUser } from "./session";
import { notifyCredentialChanged } from "./user-session-runtime";
import { deleteUser, listUsers, type User } from "./users";

function parseExpiry(value: unknown): InviteExpiryPreset {
  return value === "24h" || value === "7d" ? value : "7d";
}

function parseMaxUses(value: unknown): number | null {
  if (value === null || value === "unlimited") return null;
  if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 100) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 100) return parsed;
  }
  return 1;
}

async function requireAdminApi(
  request: Request,
  env: Env,
): Promise<{ ok: true; user: User } | { ok: false; response: Response }> {
  const user = await getSessionUser(request, env);
  if (!user) {
    return { ok: false, response: unauthorizedError() };
  }
  if (!isAdminIdentity(user, env)) {
    return { ok: false, response: jsonError("forbidden", "Admin access required.", 403) };
  }
  return { ok: true, user };
}

/** GET /admin/invites: serve the SolidJS admin shell only to the instance owner. */
export async function handleAdminInvitesShell(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env);
  if (!user) return redirectResponse("/login?next=%2Fadmin%2Finvites");
  if (!isAdminIdentity(user, env)) {
    return errorPage(
      env,
      "Access denied",
      "Only the instance owner can access invite management.",
      403,
    );
  }
  return spaResponse(env, "Admin · Invite links · overleaf-mcp");
}

/** GET /api/admin/invites: list issued invite links and registered users. */
export async function handleAdminInvitesListApi(request: Request, env: Env): Promise<Response> {
  const auth = await requireAdminApi(request, env);
  if (!auth.ok) return auth.response;

  const [invites, users] = await Promise.all([listInvites(env.DB), listUsers(env.DB)]);
  const origin = new URL(request.url).origin;
  return jsonResponse({
    user: { id: auth.user.id, login: auth.user.login, email: auth.user.email, isAdmin: true },
    origin,
    inviteOnly: isInviteOnly(env),
    maxUsers: maxUsersLimit(env),
    invites,
    users,
  });
}

/** POST /api/admin/invites: create a new expiring invite link (max 7d). */
export async function handleAdminInvitesCreateApi(request: Request, env: Env): Promise<Response> {
  const originError = requireValidOrigin(request);
  if (originError) return originError;
  const auth = await requireAdminApi(request, env);
  if (!auth.ok) return auth.response;

  const body = (await readJsonObject(request)) ?? {};
  const rawLabel =
    typeof body.label === "string" ? body.label : typeof body.note === "string" ? body.note : "";
  const label = rawLabel.trim().slice(0, 120);
  const rawExpiry = typeof body.expiresIn === "string" ? body.expiresIn : body.expiry;

  const created = await createInvite(env.DB, {
    note: label || null,
    maxUses: parseMaxUses(body.maxUses),
    expiresIn: parseExpiry(rawExpiry),
  });
  const origin = new URL(request.url).origin;
  return jsonResponse(
    {
      ok: true,
      invite: created.invite,
      url: `${origin}/invite/${created.token}`,
    },
    201,
  );
}

/** POST /api/admin/invites/:id/revoke: delete an invite link by its token_hash id. */
export async function handleAdminInviteRevokeApi(
  request: Request,
  env: Env,
  inviteId: string,
): Promise<Response> {
  const originError = requireValidOrigin(request);
  if (originError) return originError;
  const auth = await requireAdminApi(request, env);
  if (!auth.ok) return auth.response;

  const revoked = await revokeInvite(env.DB, inviteId);
  return jsonResponse({ ok: true, revoked });
}

/** POST /api/admin/users/:id/revoke: delete a user (revokes console sessions, credentials, and MCP tokens). */
export async function handleAdminUserRevokeApi(
  request: Request,
  env: Env,
  targetUserId: string,
): Promise<Response> {
  const originError = requireValidOrigin(request);
  if (originError) return originError;
  const auth = await requireAdminApi(request, env);
  if (!auth.ok) return auth.response;

  if (targetUserId === auth.user.id) {
    return jsonError("invalid_request", "You cannot revoke your own admin account.", 400);
  }
  const deleted = await deleteUser(env.DB, targetUserId);
  if (deleted) {
    await notifyCredentialChanged(env, targetUserId);
  }
  return jsonResponse({ ok: true, deleted });
}

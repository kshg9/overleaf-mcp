import { claimInviteForNewUser } from "./invites";

export interface User {
  id: string;
  login: string;
  email: string | null;
  githubId?: string | null;
}

export interface GitHubProfile {
  githubId: string;
  login: string;
  email: string | null;
}

export interface UserRecord {
  id: string;
  login: string;
  email: string | null;
  createdAt: string;
}

export async function listUsers(db: D1Database): Promise<UserRecord[]> {
  const { results } = await db
    .prepare("SELECT id, login, email, created_at FROM users ORDER BY created_at DESC LIMIT 200")
    .all<{ id: string; login: string; email: string | null; created_at: string }>();
  return results.map((row) => ({
    id: row.id,
    login: row.login,
    email: row.email,
    createdAt: row.created_at,
  }));
}

export async function deleteUser(db: D1Database, userId: string): Promise<boolean> {
  const res = await db.prepare("DELETE FROM users WHERE id = ?").bind(userId).run();
  return (res.meta.changes ?? 0) > 0;
}

export async function userExists(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS ok FROM users WHERE id = ?")
    .bind(userId)
    .first<{ ok: number }>();
  return row !== null;
}

export async function upsertUser(db: D1Database, profile: GitHubProfile): Promise<User> {
  const now = new Date().toISOString();
  const existing = await db
    .prepare("SELECT id FROM users WHERE github_id = ?")
    .bind(profile.githubId)
    .first<{ id: string }>();

  if (existing) {
    await db
      .prepare("UPDATE users SET login = ?, email = ?, updated_at = ? WHERE id = ?")
      .bind(profile.login, profile.email, now, existing.id)
      .run();
    return { id: existing.id, login: profile.login, email: profile.email };
  }

  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO users (id, github_id, login, email, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, profile.githubId, profile.login, profile.email, now, now)
    .run();
  return { id, login: profile.login, email: profile.email };
}

export type SignInResult =
  | { ok: true; user: User }
  | { ok: false; error: string };

/**
 * Sign in an existing user, or register a new user. When `inviteOnly` is true,
 * brand-new accounts must present a valid, unused, unexpired invite token,
 * which is atomically consumed before the user row is created.
 */
export async function signInOrRegisterUser(
  db: D1Database,
  profile: GitHubProfile,
  options: { inviteOnly: boolean; inviteToken?: string; maxUsers: number | null; isAdmin?: boolean },
): Promise<SignInResult> {
  const now = new Date().toISOString();
  const existing = await db
    .prepare("SELECT id FROM users WHERE github_id = ?")
    .bind(profile.githubId)
    .first<{ id: string }>();

  if (existing) {
    await db
      .prepare("UPDATE users SET login = ?, email = ?, updated_at = ? WHERE id = ?")
      .bind(profile.login, profile.email, now, existing.id)
      .run();
    return {
      ok: true,
      user: { id: existing.id, githubId: profile.githubId, login: profile.login, email: profile.email },
    };
  }

  const id = crypto.randomUUID();
  if (options.inviteOnly && !options.isAdmin) {
    const claimed = await claimInviteForNewUser(db, options.inviteToken, id, options.maxUsers);
    if (!claimed.ok) return { ok: false, error: claimed.reason };
  }

  await db
    .prepare(
      `INSERT INTO users (id, github_id, login, email, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, profile.githubId, profile.login, profile.email, now, now)
    .run();
  return { ok: true, user: { id, githubId: profile.githubId, login: profile.login, email: profile.email } };
}

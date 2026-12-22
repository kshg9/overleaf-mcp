export interface User {
  id: string;
  login: string;
  email: string | null;
}

export interface GitHubProfile {
  githubId: string;
  login: string;
  email: string | null;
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

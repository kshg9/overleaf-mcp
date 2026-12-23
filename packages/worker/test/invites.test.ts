import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createInvite, pruneExpiredInvites } from "../src/invites";
import { sha256Hex } from "../src/crypto";
import { signInOrRegisterUser, userExists } from "../src/users";

describe("invite-only gating and cleanup", () => {
  it("blocks new users without an invite, accepts a single-use invite once, and allows returning users", async () => {
    const blocked = await signInOrRegisterUser(
      env.DB,
      { githubId: "gh-1", login: "alice", email: "alice@example.com" },
      { inviteOnly: true, maxUsers: 60 },
    );
    expect(blocked.ok).toBe(false);

    const { token } = await createInvite(env.DB, { note: "friend" });
    const first = await signInOrRegisterUser(
      env.DB,
      { githubId: "gh-1", login: "alice", email: "alice@example.com" },
      { inviteOnly: true, inviteToken: token, maxUsers: 60 },
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    // Same token cannot be reused by a second person.
    const reused = await signInOrRegisterUser(
      env.DB,
      { githubId: "gh-2", login: "bob", email: "bob@example.com" },
      { inviteOnly: true, inviteToken: token, maxUsers: 60 },
    );
    expect(reused.ok).toBe(false);

    // Existing user can sign back in without an invite.
    const returning = await signInOrRegisterUser(
      env.DB,
      { githubId: "gh-1", login: "alice", email: "alice@example.com" },
      { inviteOnly: true, maxUsers: 60 },
    );
    expect(returning.ok).toBe(true);

    // Deleting the user row immediately revokes userExists.
    expect(await userExists(env.DB, first.user.id)).toBe(true);
    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(first.user.id).run();
    expect(await userExists(env.DB, first.user.id)).toBe(false);
  });

  it("rejects expired invites and prunes unused expired rows automatically", async () => {
    const expiredHash = await sha256Hex("expired-token");
    const past = new Date(Date.now() - 60_000).toISOString();
    await env.DB.prepare(
      `INSERT INTO invites (token_hash, note, created_at, expires_at)
       VALUES (?, 'old', ?, ?)`,
    )
      .bind(expiredHash, past, past)
      .run();

    const res = await signInOrRegisterUser(
      env.DB,
      { githubId: "gh-3", login: "carol", email: null },
      { inviteOnly: true, inviteToken: "expired-token", maxUsers: 60 },
    );
    expect(res.ok).toBe(false);

    const remaining = await env.DB.prepare("SELECT COUNT(*) AS count FROM invites WHERE token_hash = ?")
      .bind(expiredHash)
      .first<{ count: number }>();
    expect(remaining?.count).toBe(0);

    await pruneExpiredInvites(env.DB);
  });

  it("enforces maxUsers before consuming an invite", async () => {
    const i1 = await createInvite(env.DB);
    const i2 = await createInvite(env.DB);

    const u1 = await signInOrRegisterUser(
      env.DB,
      { githubId: "gh-10", login: "u1", email: null },
      { inviteOnly: true, inviteToken: i1.token, maxUsers: 1 },
    );
    expect(u1.ok).toBe(true);

    const u2 = await signInOrRegisterUser(
      env.DB,
      { githubId: "gh-11", login: "u2", email: null },
      { inviteOnly: true, inviteToken: i2.token, maxUsers: 1 },
    );
    expect(u2.ok).toBe(false);

    // i2 should still be unused because maxUsers rejected before claiming it.
    const row = await env.DB.prepare("SELECT uses, used_at FROM invites WHERE token_hash = ?")
      .bind(i2.tokenHash)
      .first<{ uses: number; used_at: string | null }>();
    expect(row?.uses).toBe(0);
    expect(row?.used_at).toBeNull();
  });

  it("supports multi-use invites and clears plaintext token once exhausted", async () => {
    const invite = await createInvite(env.DB, { note: "group", maxUses: 2, expiry: "7d" });

    const r1 = await signInOrRegisterUser(
      env.DB,
      { githubId: "gh-20", login: "m1", email: null },
      { inviteOnly: true, inviteToken: invite.token, maxUsers: 60 },
    );
    expect(r1.ok).toBe(true);

    const mid = await env.DB.prepare("SELECT uses, token FROM invites WHERE token_hash = ?")
      .bind(invite.tokenHash)
      .first<{ uses: number; token: string | null }>();
    expect(mid?.uses).toBe(1);
    expect(mid?.token).toBe(invite.token);

    const r2 = await signInOrRegisterUser(
      env.DB,
      { githubId: "gh-21", login: "m2", email: null },
      { inviteOnly: true, inviteToken: invite.token, maxUsers: 60 },
    );
    expect(r2.ok).toBe(true);

    const done = await env.DB.prepare("SELECT uses, token FROM invites WHERE token_hash = ?")
      .bind(invite.tokenHash)
      .first<{ uses: number; token: string | null }>();
    expect(done?.uses).toBe(2);
    expect(done?.token).toBeNull();

    const r3 = await signInOrRegisterUser(
      env.DB,
      { githubId: "gh-22", login: "m3", email: null },
      { inviteOnly: true, inviteToken: invite.token, maxUsers: 60 },
    );
    expect(r3.ok).toBe(false);
  });
});

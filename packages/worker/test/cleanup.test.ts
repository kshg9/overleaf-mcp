import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { cleanupExpiredRows } from "../src/cleanup";

describe("cleanupExpiredRows", () => {
  it("deletes expired console sessions, rate limits, and consent transactions while keeping active rows", async () => {
    const now = new Date("2027-01-02T03:00:00.000Z");
    const pastIso = new Date(now.getTime() - 60_000).toISOString();
    const futureIso = new Date(now.getTime() + 60_000).toISOString();

    await env.DB.prepare(
      `INSERT INTO users (id, github_id, login, email, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind("user-1", "1001", "octocat", "octo@example.com", pastIso, pastIso)
      .run();

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO console_sessions (token_hash, user_id, expires_at, created_at)
         VALUES (?, ?, ?, ?)`,
      ).bind("expired-session", "user-1", pastIso, pastIso),
      env.DB.prepare(
        `INSERT INTO console_sessions (token_hash, user_id, expires_at, created_at)
         VALUES (?, ?, ?, ?)`,
      ).bind("active-session", "user-1", futureIso, pastIso),
      env.DB.prepare(
        `INSERT INTO rate_limits (bucket, count, expires_at) VALUES (?, ?, ?)`,
      ).bind("expired-bucket", 5, pastIso),
      env.DB.prepare(
        `INSERT INTO rate_limits (bucket, count, expires_at) VALUES (?, ?, ?)`,
      ).bind("active-bucket", 2, futureIso),
      env.DB.prepare(
        `INSERT INTO consent_transactions (handle_hash, csrf_hash, request_json, expires_at)
         VALUES (?, ?, ?, ?)`,
      ).bind("expired-consent", "csrf-1", "{}", now.getTime() - 1000),
      env.DB.prepare(
        `INSERT INTO consent_transactions (handle_hash, csrf_hash, request_json, expires_at)
         VALUES (?, ?, ?, ?)`,
      ).bind("active-consent", "csrf-2", "{}", now.getTime() + 60_000),
    ]);

    await cleanupExpiredRows(env.DB, now);

    const sessions = await env.DB.prepare("SELECT token_hash FROM console_sessions").all<{
      token_hash: string;
    }>();
    expect(sessions.results.map((r) => r.token_hash)).toEqual(["active-session"]);

    const limits = await env.DB.prepare("SELECT bucket FROM rate_limits").all<{
      bucket: string;
    }>();
    expect(limits.results.map((r) => r.bucket)).toEqual(["active-bucket"]);

    const consents = await env.DB.prepare("SELECT handle_hash FROM consent_transactions").all<{
      handle_hash: string;
    }>();
    expect(consents.results.map((r) => r.handle_hash)).toEqual(["active-consent"]);
  });
});

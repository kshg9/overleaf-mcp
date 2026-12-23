import { env } from "cloudflare:workers";
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { beforeEach } from "vitest";

// The migrations are read at config time (vitest.config.ts) and passed in as a
// binding because the Workers runtime has no filesystem access.
beforeEach(async () => {
  const migrations = (env as Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
  await applyD1Migrations(env.DB, migrations);
  // Miniflare keeps local D1 state between tests in a file, so start each test
  // with empty application tables (children before users for the FKs).
  await env.DB.prepare("DELETE FROM invites").run();
  await env.DB.prepare("DELETE FROM consent_transactions").run();
  await env.DB.prepare("DELETE FROM overleaf_connections").run();
  await env.DB.prepare("DELETE FROM console_sessions").run();
  await env.DB.prepare("DELETE FROM rate_limits").run();
  await env.DB.prepare("DELETE FROM invites").run();
  await env.DB.prepare("DELETE FROM users").run();
});

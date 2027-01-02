# AGENTS.md — overleaf-mcp

A multi-user remote Overleaf MCP service on Cloudflare Workers. One shared
`/mcp` URL, OAuth 2.1, per-user Durable Objects. License: AGPL-3.0-or-later
(see `LICENSE` and the Credit section in README.md).

## Packages

pnpm workspaces, ESM TypeScript, strict mode:

```sh
eza --tree --level=2 -I 'node_modules|dist|coverage|test' packages
```

- `packages/core` — Overleaf engine. No Node-only imports; runs in a Durable Object.
- `packages/worker` — Cloudflare Worker: OAuth, console, JSON API, DO, SolidJS client.

## packages/core

The Overleaf-facing engine. Per-session state only: no module-level mutable
state, no `node:*` imports, no stdio. Everything takes a `SessionContext`.

```text
src/api/       Overleaf HTTP + Socket.IO 0.9 client and response types
src/ot/        Text ops, diffs, tracked changes, edit verification pipeline
src/session/   SessionContext, identity (cookie validation), active project + doc cache
src/tools/     One file per MCP tool + the registry
src/util/      fetch, cookies, base64, lock (SerialQueue), logger
src/version.ts SERVER_NAME / SERVER_VERSION (used by ping)
```

The tool registry (`src/tools/registry.ts`) is the single source of truth:
`TOOL_DEFINITIONS` (`{ name, description, inputSchema, annotations, handler }`),
`getToolDefinition`, `executeTool`. The Worker uses the definitions for
`tools/list` and validation; the DO uses `executeTool` to run them. Never
duplicate a schema between Worker and DO.

### Protocol invariants — do not break these

- `src/api/socket.ts` is a hand-rolled Socket.IO 0.9 client over a Workers
  WebSocket (`fetch` with `Upgrade: websocket` + `response.webSocket`). The
  Overleaf `socket.io-client` fork drops cookies; do not switch to it.
- `update.meta` may contain **only `tc`**. Sending `source`, `ts`, or `user_id`
  makes Overleaf reject the update and disconnect. `meta.tc` is an 18-hex ID
  seed (`generateIdSeed` in `src/ot/trackedChanges.ts`).
- `track: "on"` is the `edit_file` / `find_and_replace` default. Tracked deletes
  remove text from `docLines`; deleted text lives in `ranges`. Never restore it.
- Rejecting a tracked change is client-side OT: build the inverse op with
  `u: true` and send it via `applyOtUpdate`. There is no reject endpoint.
- Comments take two steps (create thread message, then the comment op); clean
  up orphan threads on failure.
- `set_track_changes` changes only the caller's entry in the per-user map.
- Strict HTTP routes reject `_csrf` in JSON bodies; use the `X-Csrf-Token`
  header.
- `compile` uses a string `rootResourcePath`; `built_cleanly` (not
  `status === "success"`) means no LaTeX errors.
- Writes are serialized per project (`SerialQueue` / project lock) and verified
  (`verifyEdit`, stale-read baselines). Concurrency bugs here are silent.

## packages/worker

```text
src/                Worker runtime: router, OAuth provider wiring, GitHub login,
                    console + connect APIs, credential crypto/storage, rate
                    limits, UserSession Durable Object (user-session.ts),
                    invites + admin API, daily cron cleanup (cleanup.ts)
src/client/         SolidJS 2 + DaisyUI SPA (Vite -> dist/client, served via ASSETS)
migrations/         D1 migrations
wrangler.jsonc      Bindings: OAUTH_KV, DB (D1), USER_SESSION (DO), ASSETS, vars
```

Request flow: MCP client -> `/mcp` (bearer token) -> `{ userId }` from OAuth
props -> `env.USER_SESSION.idFromName(userId)` DO RPC -> `executeTool` in core.
The DO holds the decrypted Overleaf cookie, the socket, and all session state.

Credentials (Overleaf cookie + CSRF) are AES-256-GCM encrypted in D1
(`src/crypto.ts`, `src/credentials.ts`). Never log them or put them in tool
results or OAuth props. Auth expiry maps to `OVERLEAF_REAUTH_REQUIRED`; missing
connection maps to `NO_OVERLEAF_CONNECTION`.

## Commands

```sh
pnpm run check           # typecheck + all tests (core and worker)
pnpm run build           # core + Vite client + single-file MCP App (embedded in compile-app-html.ts)
pnpm run dev             # build + wrangler dev (needs packages/worker/.dev.vars)
pnpm run deploy          # build + wrangler deploy
pnpm run deploy:dry-run  # build + wrangler deploy --dry-run
```

Protocol / UX features live in `packages/worker/src/mcpElicitation.ts`
(MRTR URL-mode elicitation for Overleaf reconnect) and
`packages/worker/src/client/app/` (the SolidJS MCP App, registered as
a `ui://` resource in `src/index.ts`).

Run `wrangler` commands from `packages/worker` (or via the root scripts); from
the workspace root directly, Wrangler refuses to guess the workspace app.

Tests: `packages/core/test` uses Vitest with fake Overleaf HTTP/Socket.IO
servers; `packages/worker/test` uses `@cloudflare/vitest-plugin`. Keep both
green before committing.

## Recipes

**Add a tool:** one file in `packages/core/src/tools/`, add it to
`registry.ts`, set `annotations`, add a test in `packages/core/test`.

**Change the schema:** add a new numbered migration; never edit an applied one.
Apply with `wrangler d1 migrations apply DB --remote` before deploying.

**Finish any change:** run `pnpm run check`.

## Security rules

- Every query for user data is scoped by `userId`.
- State-changing routes check the request origin.
- Redirect targets go through `safeLocalNext`; check the normalised result,
  not only the input.
- Keep the Content-Security-Policy strict: no inline or third-party scripts.

## Stop and ask

Anything touching auth, consent, encryption, invites, a migration, or the
protocol invariants above: say what you plan first, or hand it to a stronger
model.

## Conventions

- No `any` unless unavoidable; validate at trust boundaries.
- No emojis in commits, issues, comments, or code.
- Tool names, descriptions, and argument names are stable API; changing them is
  a breaking change.
- Never commit, push or deploy unless the user asks.
- Use `pnpm run deploy:dry-run` to preview. Never append `--dry-run` to
  `pnpm deploy`; some pnpm versions drop it and deploy for real.

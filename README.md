# overleaf-mcp

A multi-user remote Overleaf MCP service on Cloudflare Workers. One shared MCP
endpoint at `https://<your-worker>/mcp` with OAuth 2.1, a web console where
each user connects their Overleaf account by pasting their session cookie, and
a per-user Durable Object that keeps the Overleaf session isolated.

Licensed AGPL-3.0-or-later (see `LICENSE`). Not affiliated with or endorsed by
Overleaf.

## How it works

```text
MCP client  --HTTPS /mcp (OAuth bearer token)-->  Cloudflare Worker
                                                    |-- OAuth 2.1 + GitHub sign-in + web console
                                                    `--> UserSession Durable Object (one per user)
                                                           `-- Overleaf engine: Socket.IO session,
                                                               doc cache, tracked changes
```

Overleaf has no third-party OAuth, so users connect by pasting their Overleaf
session cookie in the web console (sign in with GitHub first). Cookies are
validated, encrypted with AES-256-GCM, and stored in D1. They expire after
roughly 5 days; tool calls then return `OVERLEAF_REAUTH_REQUIRED` with a link
to reconnect at `/console/connect`.

## Repository layout

```text
packages/core     Overleaf engine: MCP tools, HTTP + Socket.IO 0.9 client, OT/tracked changes
packages/worker   Cloudflare Worker: OAuth, console, JSON API, Durable Object, SolidJS client
```

See `AGENTS.md` for architecture details and invariants.

## Setup

Prerequisites: Node 22+, pnpm, a Cloudflare account, and a GitHub OAuth app.

1. `pnpm install`

2. Create Cloudflare resources and update the ids plus `MCP_RESOURCE` and
   `SOURCE_REPO_URL` in `packages/worker/wrangler.jsonc`:

   ```sh
   cd packages/worker
   npx wrangler kv namespace create OAUTH_KV
   npx wrangler d1 create overleaf-mcp
   npx wrangler d1 migrations apply overleaf-mcp --remote
   ```

3. Create a GitHub OAuth app with callback URL
   `https://<your-worker-host>/auth/github/callback`, then set secrets:

   ```sh
   cd packages/worker
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   npx wrangler secret put OVERLEAF_CREDENTIAL_KEY   # e.g. openssl rand -base64 32
   ```

4. Deploy and connect:

   ```sh
   pnpm run deploy
   ```

   Add `https://<your-worker-host>/mcp` to your MCP client; it discovers OAuth
   automatically. Sign in with GitHub, paste your Overleaf cookie, approve, and
   the tools are ready.

## Development

```sh
pnpm run build          # core + SolidJS client (Vite)
pnpm run check          # typecheck + all tests
pnpm run dev            # build + wrangler dev (needs packages/worker/.dev.vars)
```

Copy `packages/worker/.dev.vars.example` to `packages/worker/.dev.vars` for
local secrets, and register `http://localhost:8787/auth/github/callback` as a
second callback URL on the GitHub OAuth app.

`pnpm run dev` builds with `OVERLEAF_LAB=1`, which adds the dev-only `/lab` route:
side-by-side previews of the auth, connect, and consent flows plus the tracked
changes visualizer with live `@kitlangton/knobs` controls. Production builds omit
the lab route and its dependencies; set `OVERLEAF_LAB=1` explicitly to preview
it with `pnpm --filter @overleaf-mcp/worker build`.

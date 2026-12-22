# overleaf-mcp

A multi-user remote Overleaf MCP service, inspired by
[`overleaf-mcp`](https://github.com/netique/overleaf-mcp). It exposes one shared
MCP endpoint at `https://<your-worker>/mcp` with automatic OAuth 2.1
(DCR/CIMD + PKCE), a SolidJS 2 + DaisyUI web console where each user connects
their Overleaf account once by pasting their Overleaf session cookie, and
per-user Durable Objects that keep the Overleaf Socket.IO session, doc cache,
and tracked-changes workflow isolated.

Licensed AGPL-3.0-or-later (see `LICENSE`); the running service links to its
source in the footer per AGPL §13. Not affiliated with or endorsed by Overleaf.

## Architecture

```text
MCP client (e.g. Gemini web, Claude, MCP Inspector)
  |  HTTPS /mcp (Streamable HTTP, Bearer token from our OAuth 2.1 server)
  v
Cloudflare Worker (control plane)
  |-- OAuthProvider: /oauth/*, /.well-known/*; /authorize handled by our consent page
  |-- GitHub sign-in, console sessions, Connect Overleaf cookie API
  |-- MCP handler: static tool list from packages/core registry
  |     `-- each call -> UserSession Durable Object (one per user id)
  |-- Static assets: built SolidJS 2 + DaisyUI client (/assets/app.js, app.css)
  `-- D1 + KV(OAUTH_KV) + secrets
            ^
            | Durable Object RPC
            v
UserSession (one per user)
  |-- encrypted Overleaf cookie/CSRF loaded from D1, cached per DO
  |-- one Socket.IO 0.9 connection to overleaf.com
  |-- active project, doc cache, write target, serialized project calls
  `-- Overleaf engine (packages/core)
```

Overleaf does not offer third-party OAuth. We never ask for Overleaf passwords
or proxy Overleaf's login page. Instead:

1. MCP client <-> this service uses real OAuth 2.1, so pasting the `/mcp` URL
   is enough (no manual client ID/secret).
2. The user signs in with GitHub for a stable account. After GitHub sign-in
   they return to the consent page.
3. If Overleaf is not connected yet, the SolidJS consent page embeds the
   Connect Overleaf form with concise numbered steps: open
   `overleaf.com/project` in the same browser, open DevTools -> Network,
   reload, select the `project` request, copy the `Cookie` request header
   value, and paste it into the form. The same form is available later at
   `/console/connect`. A bare `overleaf_session2` value (starting with
   `s%3A...`) or a line copied with the `Cookie:` prefix is normalized
   automatically.
4. The service validates the cookie against `GET /project`, extracts
   `ol-user_id`, `ol-usersEmail`, and `ol-csrfToken`, encrypts the bundle with
   AES-GCM, and stores it in D1. The console shows the connected Overleaf
   email and user id.

Overleaf session cookies last roughly 5 days. When one expires, tool calls
return `OVERLEAF_REAUTH_REQUIRED` with a console URL; reconnect there by
pasting a fresh cookie.

## Repository layout

```text
packages/core     Overleaf engine: no Node-only imports, per-session context
packages/worker   Cloudflare Worker, Durable Object, OAuth, JSON API, SolidJS 2 + DaisyUI client
```

## Setup

Prerequisites: Node 22+, a Cloudflare account, and a GitHub OAuth app.

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create Cloudflare resources:

   ```sh
   cd packages/worker
   npx wrangler kv namespace create OAUTH_KV
   npx wrangler d1 create overleaf-mcp
   npx wrangler d1 migrations apply overleaf-mcp --remote
   ```

   Update the KV id, D1 database id, `MCP_RESOURCE`
   (`https://<your-worker-host>/mcp`), and `SOURCE_REPO_URL` in
   `packages/worker/wrangler.jsonc`.

3. Create a GitHub OAuth app with callback URL
   `https://<your-worker-host>/auth/github/callback`. Set secrets:

   ```sh
   cd packages/worker
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   npx wrangler secret put OVERLEAF_CREDENTIAL_KEY   # at least 32 random bytes, e.g. openssl rand -base64 32
   ```

4. Deploy:

   ```sh
   npm run deploy
   ```

5. Use `https://<your-worker-host>/mcp` as the remote MCP server URL in an MCP
   client. The client discovers OAuth automatically, opens the SolidJS consent
   page, signs you in with GitHub, and then shows the Connect Overleaf cookie
   form inline with concise numbered steps. Paste your Overleaf cookie, approve
   access, and the tools are ready. You can also connect or reconnect later at
   `https://<your-worker-host>/console/connect`.

## Development

```sh
npm run build          # core + SolidJS/DaisyUI client (Vite)
npm run typecheck
npm test
npm run deploy:dry-run
```

`npm run build` builds `packages/core` and the client into
`packages/worker/dist/client` (`assets/app.js`, `assets/app.css`). The Worker
serves those files through the `ASSETS` binding. Run `wrangler` commands from
`packages/worker` or through the root scripts; running `npx wrangler deploy
--dry-run` from the workspace root fails because Wrangler refuses to guess the
workspace app.

Local Worker dev:

```sh
cp packages/worker/.dev.vars.example packages/worker/.dev.vars
npm run dev            # builds core + client, then runs wrangler dev
```

Set local secrets with a `.dev.vars` file in `packages/worker` (never commit
it): `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `OVERLEAF_CREDENTIAL_KEY`.
Use `MCP_RESOURCE=http://localhost:8787/mcp` and register
`http://localhost:8787/auth/github/callback` as a second callback URL on the
GitHub OAuth app while developing.

## Routes

| Route | Purpose |
| --- | --- |
| `GET/POST /mcp` | Protected MCP endpoint (OAuth bearer token; `{ userId }` in grant props) |
| `GET /authorize` | SolidJS consent page shell |
| `POST /authorize` | Approve/deny form submission (redirects to the MCP client) |
| `GET /api/authorize` | Consent context JSON (client, publisher domain, redirect host, loopback warning, scopes, handle, user, connection) |
| `/oauth/register`, `/oauth/token`, `/.well-known/*` | Served by `workers-oauth-provider` |
| `GET /` | SolidJS landing page shell |
| `GET /login`, `GET /login/github`, `GET /auth/github/callback` | Login page shell and GitHub OAuth (PKCE + state) |
| `GET /console` | Console page shell (requires session; redirects to login) |
| `GET /console/connect` | Cookie-paste Connect Overleaf page shell (requires session) |
| `GET /api/session` | Public session summary for landing/login pages |
| `GET /api/console` | Signed-in user, Overleaf connection status, MCP URL |
| `POST /api/connect/manual` | Validate, encrypt, and save a pasted cookie (auth + Origin + rate limit) |
| `POST /api/disconnect` | Remove the stored Overleaf credential (auth + Origin) |
| `POST /api/logout` | End the console session and clear its cookie (Origin) |
| `GET /assets/*` | Built SolidJS/DaisyUI client assets (`ASSETS` binding) |
| `GET /healthz` | Plain `ok` health check |

Every state-changing API call checks the `Origin` header against the request
origin. Console session tokens are stored in D1 only as SHA-256 hashes.
Overleaf cookies and CSRF tokens are stored as AES-256-GCM ciphertext with AAD
binding them to the owning user and field (`v1.<iv>.<ciphertext>`); plaintext
credentials are never logged, returned by tools, or placed in OAuth props.

## Configuration

| Name | Kind | Notes |
| --- | --- | --- |
| `MCP_RESOURCE` | var | Exact `/mcp` URL; tokens and resource metadata are bound to it. The Worker refuses to serve another origin. |
| `SOURCE_REPO_URL` | var | Public repository of the running source; linked from every page footer under AGPL §13. |
| `OAUTH_KV` | KV binding | OAuth grants/transactions and short-lived console login state. |
| `DB` | D1 binding | Users, console sessions, encrypted connections, rate limits. |
| `USER_SESSION` | Durable Object binding | One `UserSession` per user id. |
| `ASSETS` | Static assets binding | Built SolidJS/DaisyUI client in `packages/worker/dist/client`. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | secrets | GitHub OAuth App for console sign-in and MCP consent. |
| `OVERLEAF_CREDENTIAL_KEY` | secret | At least 32 bytes; key = SHA-256(secret) for AES-GCM credential encryption. Rotating it requires every user to reconnect. |

Rate limiting is fixed-window in D1 for login start, authorize GETs, and
cookie-paste attempts (per user).

The Connect Overleaf guide lives in
`packages/worker/src/client/components/CookieGuide.tsx`: five numbered steps,
a monospace header example, and a compact three-card DevTools reference strip.
The UI uses a minimal dark theme (SolidJS 2 + DaisyUI custom theme, Tailwind CSS
v4, self-hosted Red Hat Display / Commissioner / Red Hat Mono via Fontsource).
The site footer is a single minimal `Source` link plus `AGPL-3.0-or-later`.

## Verification status

- `packages/core`: 81 unit tests (context, registry, cookie, base64, identity,
  and Overleaf protocol behavior against fake HTTP/Socket.IO servers).
- `packages/worker`: 25 tests with `@cloudflare/vitest-plugin` covering OAuth
  discovery/DCR/consent/deny, GitHub sign-in, console login, cookie-paste
  connect (success, invalid/expired cookie, bare-value/`Cookie:` normalization,
  origin/auth checks, rate limit, inline consent connect), encryption/AAD,
  cross-user isolation, reauth mapping, cookie rotation persistence, tool
  execution through the `UserSession` Durable Object with stubbed network, MCP
  body limits (a 10 MiB `upload_file` payload is accepted; bodies over 20 MiB
  are rejected), and the built SolidJS/DaisyUI assets.
- `npm run build` (core + Vite client), `tsc` for all workspaces,
  `wrangler deploy --dry-run` pass locally.
- **Not yet verified:** a real Cloudflare deployment and the Workers outbound
  `fetch` + WebSocket-upgrade spike against `overleaf.com` with a scratch
  account. That requires the hosting domain, KV/D1 ids, and GitHub OAuth app
  secrets. Treat deployed Socket.IO connectivity as unproven until that manual
  E2E passes.

## Behavior notes

- One shared `/mcp` URL; OAuth token identity selects the per-user Durable
  Object.
- `upload_file` accepts only `content_base64` (bounded size). `local_path` and
  remote `source_url` are not available in overleaf-mcp.
- Auth failures never launch Chrome; they return `OVERLEAF_REAUTH_REQUIRED`
  with the console reconnect URL. Missing connections return
  `NO_OVERLEAF_CONNECTION`.
- `ping` reports the overleaf-mcp version and connection state without contacting
  Overleaf.
- Base URL is fixed to `https://www.overleaf.com` in v1.
- One Overleaf connection per user; multiple MCP clients for the same user
  share one Durable Object session.
- Overleaf connection is cookie-paste only (no CLI, npm package, or browser
  extension). Bare `overleaf_session2` values and `Cookie:`-prefixed lines are
  normalized before validation.
- Web UI is a SolidJS 2 single-page app styled with a minimal dark DaisyUI
  theme (Tailwind CSS v4, self-hosted fonts), built with Vite and served as
  static assets; the Worker exposes JSON APIs under `/api/*`.

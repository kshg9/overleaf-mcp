import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { UserSession } from "./user-session";

interface BaseEnv {
  OAUTH_KV: KVNamespace;
  DB: D1Database;
  /** Static assets binding for the built SolidJS client. */
  ASSETS: Fetcher;
  USER_SESSION: DurableObjectNamespace<UserSession>;
  /** Exact protected resource URL, e.g. https://host/mcp. */
  MCP_RESOURCE: string;
  /** Public repository URL offered to users under AGPL-3.0 section 13. */
  SOURCE_REPO_URL: string;
  /** GitHub OAuth App credentials. Leave unset to disable sign-in. */
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** Secret used to derive the AES-GCM key for stored Overleaf credentials (>= 32 bytes). */
  OVERLEAF_CREDENTIAL_KEY?: string;
  /** Set to "true" to require a single-use invite link for new accounts. */
  INVITE_ONLY?: string;
  /** Optional hard cap on total users allowed to activate via invites. */
  MAX_USERS?: string;
  /** GitHub username (login) of the instance owner who gets /admin access. */
  ADMIN_GITHUB_LOGIN?: string;
  /** Optional numeric GitHub user ID of the instance owner (takes precedence over login). */
  ADMIN_GITHUB_ID?: string;
}

declare global {
  // `env` from cloudflare:workers / cloudflare:test is typed as Cloudflare.Env.
  namespace Cloudflare {
    interface Env extends BaseEnv {}
  }
  interface Env extends BaseEnv {
    /** Injected by workers-oauth-provider for the defaultHandler routes. */
    OAUTH_PROVIDER: OAuthHelpers;
  }
}

export {};

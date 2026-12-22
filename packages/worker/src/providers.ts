// GitHub OAuth App sign-in for the console and MCP consent. Follows the
// authorization-code + PKCE flow used by the reference starter.

import type { GitHubProfile } from "./users";

export class ProviderAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderAuthError";
  }
}

interface GitHubCredentials {
  clientId: string;
  clientSecret: string;
}

function credentialsFor(env: Env): GitHubCredentials | null {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return null;
  return { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET };
}

export function isGitHubConfigured(env: Env): boolean {
  return credentialsFor(env) !== null;
}

/** Must match the callback URL registered in the GitHub OAuth App. */
export function callbackUrl(env: Env): string {
  return `${new URL(env.MCP_RESOURCE).origin}/auth/github/callback`;
}

export function buildGitHubAuthorizeUrl(
  env: Env,
  params: { state: string; codeChallenge: string },
): string {
  const credentials = credentialsFor(env);
  if (!credentials) throw new Error("GitHub sign-in is not configured.");
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", credentials.clientId);
  url.searchParams.set("redirect_uri", callbackUrl(env));
  url.searchParams.set("state", params.state);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("scope", "read:user user:email");
  return url.toString();
}

interface TokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

export async function exchangeGitHubCode(
  env: Env,
  params: { code: string; codeVerifier: string },
): Promise<string> {
  const credentials = credentialsFor(env);
  if (!credentials) throw new ProviderAuthError("GitHub sign-in is not configured.");
  const body = new URLSearchParams({
    client_id: credentials.clientId,
    client_secret: credentials.clientSecret,
    code: params.code,
    redirect_uri: callbackUrl(env),
    code_verifier: params.codeVerifier,
  });
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
  });
  const data = (await response.json().catch(() => ({}))) as TokenResponse;
  if (!response.ok || data.error || !data.access_token) {
    const reason = data.error ?? `HTTP ${response.status}`;
    throw new ProviderAuthError(`GitHub rejected the sign-in (${reason}).`);
  }
  return data.access_token;
}

export async function fetchGitHubProfile(accessToken: string): Promise<GitHubProfile> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "overleaf-mcp",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const response = await fetch("https://api.github.com/user", { headers });
  if (!response.ok) {
    throw new ProviderAuthError(`GitHub user lookup failed (HTTP ${response.status}).`);
  }
  const user = (await response.json()) as { id?: number; login?: string; email?: string | null };
  if (typeof user.id !== "number" || typeof user.login !== "string") {
    throw new ProviderAuthError("GitHub returned an unexpected profile.");
  }
  let email = user.email ?? null;
  if (!email) {
    const emailResponse = await fetch("https://api.github.com/user/emails", { headers });
    if (emailResponse.ok) {
      const emails = (await emailResponse.json()) as Array<{
        email?: string;
        primary?: boolean;
        verified?: boolean;
      }>;
      const best =
        emails.find((entry) => entry.primary && entry.verified) ??
        emails.find((entry) => entry.verified);
      email = best?.email ?? null;
    }
  }
  return { githubId: String(user.id), login: user.login, email };
}

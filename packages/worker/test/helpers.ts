import { env, SELF } from "cloudflare:test";
import { expect, vi } from "vitest";
import { randomToken, sha256Base64Url, sha256Hex } from "../src/crypto";
import type { AuthorizeInfo } from "../src/client/api";

export const BASE = "http://localhost:8787";
export const REDIRECT_URI = "http://localhost:9999/callback";
export const CLIENT_STATE = "client-state-123";

export type Jar = Map<string, string>;

export function getSetCookies(response: Response): string[] {
  const headers = response.headers as Headers & {
    getSetCookie?: () => string[];
    getAll?: (name: string) => string[];
  };
  if (typeof headers.getSetCookie === "function") return headers.getSetCookie();
  if (typeof headers.getAll === "function") return headers.getAll("Set-Cookie");
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

export function storeCookies(response: Response, jar: Jar): void {
  for (const cookie of getSetCookies(response)) {
    const [pair = ""] = cookie.split(";");
    const index = pair.indexOf("=");
    const name = pair.slice(0, index);
    const value = pair.slice(index + 1);
    if (!value || /Max-Age=0/i.test(cookie)) jar.delete(name);
    else jar.set(name, value);
  }
}

export function cookieHeader(jar: Jar): string {
  return Array.from(jar.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

export async function request(
  jar: Jar,
  pathOrUrl: string,
  init: RequestInit = {},
): Promise<Response> {
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${BASE}${pathOrUrl}`;
  const headers = new Headers(init.headers);
  const cookies = cookieHeader(jar);
  if (cookies) headers.set("Cookie", cookies);
  const response = await SELF.fetch(url, { redirect: "manual", ...init, headers });
  storeCookies(response, jar);
  return response;
}

export async function formPost(
  jar: Jar,
  path: string,
  fields: Record<string, string> | URLSearchParams,
  options: { origin?: string | null } = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
  };
  const origin = options.origin === undefined ? BASE : options.origin;
  if (origin !== null) headers.Origin = origin;
  const body = fields instanceof URLSearchParams ? fields : new URLSearchParams(fields);
  return request(jar, path, { method: "POST", headers, body: body.toString() });
}

export async function getJson<T>(
  jar: Jar,
  path: string,
): Promise<{ response: Response; body: T }> {
  const response = await request(jar, path);
  const body = (await response.json()) as T;
  return { response, body };
}

export async function postJson<T>(
  jar: Jar,
  path: string,
  body: unknown,
  options: { origin?: string | null } = {},
): Promise<{ response: Response; body: T }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const origin = options.origin === undefined ? BASE : options.origin;
  if (origin !== null) headers.Origin = origin;
  const response = await request(jar, path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    // Non-JSON error response.
  }
  return { response, body: parsed as T };
}

export async function registerClient(): Promise<string> {
  const response = await SELF.fetch(`${BASE}/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Test MCP client",
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { client_id: string };
  return body.client_id;
}

export async function startAuthorization(
  jar: Jar,
  clientId: string,
  scope = "mcp",
): Promise<{
  verifier: string;
  challenge: string;
  response: Response;
  info: AuthorizeInfo;
  authorizePath: string;
}> {
  const verifier = randomToken(32);
  const challenge = await sha256Base64Url(verifier);
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    state: CLIENT_STATE,
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope,
  });
  const authorizePath = `/authorize?${params.toString()}`;
  const response = await request(jar, authorizePath);
  const { response: apiResponse, body: info } = await getJson<AuthorizeInfo>(
    jar,
    `/api/authorize?${params.toString()}`,
  );
  expect(apiResponse.status).toBe(200);
  return { verifier, challenge, response, info, authorizePath };
}

export async function exchangeCode(
  clientId: string,
  code: string,
  verifier: string,
): Promise<string> {
  const response = await SELF.fetch(`${BASE}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: verifier,
    }),
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { access_token: string };
  return body.access_token;
}

export function githubFetch(profile: {
  id: number;
  login: string;
  email: string | null;
  verifiedEmail?: string;
}): ReturnType<typeof vi.fn> {
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://github.com/login/oauth/access_token") {
      return Response.json({ access_token: "gh-access-token", token_type: "bearer" });
    }
    if (url === "https://api.github.com/user") {
      return Response.json({
        id: profile.id,
        login: profile.login,
        email: profile.email,
      });
    }
    if (url === "https://api.github.com/user/emails") {
      return Response.json([
        {
          email: profile.verifiedEmail ?? "verified@example.com",
          primary: true,
          verified: true,
        },
      ]);
    }
    throw new Error(`Unexpected outbound fetch: ${url} ${init?.method ?? "GET"}`);
  });
  return mock;
}

export interface OAuthOutcome {
  accessToken: string;
  clientId: string;
  verifier: string;
  handle: string;
  consentInfo: AuthorizeInfo;
}

/**
 * Drive the human OAuth flow for a fresh MCP client: DCR, consent API,
 * "Sign in with GitHub", stubbed GitHub token+profile exchange, callback,
 * approval and token exchange. Leaves the console session cookie in `jar`.
 */
export async function completeOAuth(
  jar: Jar,
  profile: { id: number; login: string; email: string | null; verifiedEmail?: string },
): Promise<OAuthOutcome> {
  const clientId = await registerClient();
  const { verifier, info, authorizePath } = await startAuthorization(jar, clientId);
  expect(info.user).toBeNull();

  // Signed-out consent sends the browser through GitHub sign-in first.
  const start = await request(
    jar,
    `/login/github?next=${encodeURIComponent(authorizePath)}`,
  );
  expect(start.status).toBe(302);
  const githubLocation = new URL(start.headers.get("Location")!);
  const providerState = githubLocation.searchParams.get("state")!;

  vi.stubGlobal("fetch", githubFetch(profile));
  const callback = await request(
    jar,
    `/auth/github/callback?code=gh-code&state=${encodeURIComponent(providerState)}`,
  );
  vi.unstubAllGlobals();
  expect(callback.status).toBe(302);
  const backToConsent = callback.headers.get("Location")!;
  expect(backToConsent.startsWith("/authorize?")).toBe(true);

  // The signed-in consent context now offers approval (and the cookie form).
  const { response: consentResponse, body: consentInfo } = await getJson<AuthorizeInfo>(
    jar,
    `/api/authorize${backToConsent.slice("/authorize".length)}`,
  );
  expect(consentResponse.status).toBe(200);
  expect(consentInfo.user).not.toBeNull();
  const approve = await formPost(jar, "/authorize", {
    handle: consentInfo.handle,
    csrf: consentInfo.csrf,
    decision: "approve",
    scope: "mcp",
  });
  expect(approve.status).toBe(302);
  const clientRedirect = new URL(approve.headers.get("Location")!);
  expect(`${clientRedirect.origin}${clientRedirect.pathname}`).toBe(REDIRECT_URI);
  expect(clientRedirect.searchParams.get("state")).toBe(CLIENT_STATE);
  const code = clientRedirect.searchParams.get("code")!;
  expect(code.length).toBeGreaterThan(10);

  const accessToken = await exchangeCode(clientId, code, verifier);
  return { accessToken, clientId, verifier, handle: consentInfo.handle, consentInfo };
}

export function parseMcpText(text: string): string {
  const dataLine = text.split("\n").find((line) => line.startsWith("data:"));
  const payload = dataLine ? dataLine.slice(5).trim() : text;
  const message = JSON.parse(payload) as { result?: { content?: Array<{ text?: string }> } };
  return message.result?.content?.[0]?.text ?? "";
}

export function parseMcpMessage(text: string): Record<string, unknown> {
  const dataLine = text.split("\n").find((line) => line.startsWith("data:"));
  const payload = dataLine ? dataLine.slice(5).trim() : text;
  return JSON.parse(payload) as Record<string, unknown>;
}

export async function mcpCall(
  accessToken: string,
  method: string,
  params: Record<string, unknown> = {},
  id = 1,
): Promise<{ status: number; raw: string; message: Record<string, unknown> }> {
  const response = await SELF.fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const raw = await response.text();
  let message: Record<string, unknown> = {};
  try {
    message = parseMcpMessage(raw);
  } catch {
    // Non-JSON error page; caller inspects status/raw.
  }
  return { status: response.status, raw, message };
}

export async function callTool(
  accessToken: string,
  name: string,
  args: Record<string, unknown> = {},
): Promise<{ text: string; isError: boolean; message: Record<string, unknown> }> {
  const { status, raw, message } = await mcpCall(accessToken, "tools/call", {
    name,
    arguments: args,
  });
  expect(status, raw).toBe(200);
  const result = message.result as
    | { content?: Array<{ text?: string }>; isError?: boolean }
    | undefined;
  return {
    text: result?.content?.[0]?.text ?? "",
    isError: result?.isError === true,
    message,
  };
}

export function overleafProjectHtml(options: {
  userId?: string;
  email?: string;
  csrf?: string;
} = {}): string {
  const userId = options.userId ?? "ol-user-1";
  const email = options.email ?? "writer@example.com";
  const csrf = options.csrf ?? "csrf-token-1";
  return `<!doctype html><html><head>
    <meta name="ol-user_id" content="${userId}">
    <meta name="ol-usersEmail" content="${email}">
    <meta name="ol-csrfToken" content="${csrf}">
  </head><body>Dashboard</body></html>`;
}

export async function seedConsoleUser(
  options: {
    userId?: string;
    login?: string;
    email?: string | null;
    githubId?: string;
    token?: string;
  } = {},
): Promise<{ userId: string; token: string; jar: Jar }> {
  const userId = options.userId ?? crypto.randomUUID();
  const login = options.login ?? "octocat";
  const email = options.email === undefined ? "octocat@example.com" : options.email;
  const token = options.token ?? randomToken(32);
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare(
    `INSERT INTO users (id, github_id, login, email, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(userId, options.githubId ?? `gh-${userId}`, login, email, now, now)
    .run();
  await env.DB.prepare(
    `INSERT INTO console_sessions (token_hash, user_id, expires_at, created_at)
     VALUES (?, ?, ?, ?)`,
  )
    .bind(await sha256Hex(token), userId, expiresAt, now)
    .run();
  return { userId, token, jar: new Map([["overleaf_mcp_session", token]]) };
}

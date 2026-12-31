import { env, SELF } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cookieAad,
  csrfAad,
  decryptCredential,
} from "../src/crypto";
import { getConnectionRow, getConnectionStatus } from "../src/credentials";
import type { AuthorizeInfo, ConsoleInfo } from "../src/client/api";
import {
  BASE,
  CLIENT_STATE,
  REDIRECT_URI,
  callTool,
  exchangeCode,
  formPost,
  getJson,
  overleafProjectHtml,
  postJson,
  registerClient,
  request,
  seedConsoleUser,
  startAuthorization,
  type Jar,
} from "./helpers";

const KEY = "test-credential-key-0123456789abcdef0123456789abcdef";
const RAW_COOKIE = "overleaf_session2=s%3Asecret-cookie-value; overleaf.sid=abc";

function stubOverleaf(options: {
  status?: number;
  location?: string;
  userId?: string;
  email?: string;
  csrf?: string;
} = {}) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, init });
      if (url !== "https://www.overleaf.com/project") {
        throw new Error(`Unexpected outbound fetch: ${url}`);
      }
      if (options.status && options.status >= 300) {
        return new Response(null, {
          status: options.status,
          headers: options.location ? { location: options.location } : {},
        });
      }
      return new Response(
        overleafProjectHtml({
          userId: options.userId,
          email: options.email,
          csrf: options.csrf,
        }),
        { status: 200, headers: { "content-type": "text/html" } },
      );
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Connect Overleaf with a pasted cookie", () => {
  it("serves the SolidJS shell and built guide assets; console pages require sign-in", async () => {
    const anonymous: Jar = new Map();
    const redirect = await request(anonymous, "/console/connect?next=%2Fconsole%3Fconnected%3D1");
    expect(redirect.status).toBe(302);
    expect(redirect.headers.get("Location")).toBe(
      `/login?next=${encodeURIComponent("/console/connect?next=%2Fconsole%3Fconnected%3D1")}`,
    );

    const { jar } = await seedConsoleUser();
    const page = await request(jar, "/console/connect");
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("/assets/app.js");
    expect(html).toContain("/assets/app.css");
    expect(html).toContain("AGPL-3.0-or-later");
    expect(page.headers.get("content-security-policy")).toContain("script-src 'self'");

    // The guide steps and reference strip live in the built SolidJS bundle.
    const appJs = await SELF.fetch(`${BASE}/assets/app.js`);
    expect(appJs.status).toBe(200);
    const bundle = await appJs.text();
    expect(bundle).toContain("Where do I find my Overleaf cookie?");
    expect(bundle).toContain("Open DevTools");
    expect(bundle).toContain("Request Headers");
    expect(bundle).toContain("overleaf_session2=");
    expect(bundle).toContain("AES-256-GCM");
    expect(bundle).toContain("Reconnect Overleaf");
    expect(bundle).not.toContain("Craft controls");
    expect(bundle).not.toContain("kitlangton");

    const appCss = await SELF.fetch(`${BASE}/assets/app.css`);
    expect(appCss.status).toBe(200);
    const css = await appCss.text();
    expect(css).toContain("ui-sans-serif");
    expect(css).not.toContain("Red Hat Display");

    const { response: apiResponse, body: info } = await getJson<ConsoleInfo>(jar, "/api/console");
    expect(apiResponse.status).toBe(200);
    expect(info.user).toMatchObject({ login: "octocat", email: "octocat@example.com" });
    expect(info.connection).toEqual({ state: "none" });
    expect(info.mcpResource).toBe(`${BASE}/mcp`);
  });

  it("validates, encrypts, and stores the cookie; invalid input never overwrites it", async () => {
    const { userId, jar } = await seedConsoleUser();
    const calls = stubOverleaf({ userId: "ol-manual", email: "manual@example.com", csrf: "csrf-m" });

    const { response, body } = await postJson<{
      ok: true;
      connection: { state: string; email?: string; overleafUserId?: string };
    }>(jar, "/api/connect/manual", { cookie: RAW_COOKIE });
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.connection).toMatchObject({
      state: "connected",
      email: "manual@example.com",
      overleafUserId: "ol-manual",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://www.overleaf.com/project");
    expect(new Headers(calls[0]!.init?.headers).get("Cookie")).toBe(RAW_COOKIE);

    const status = await getConnectionStatus(env.DB, userId);
    expect(status).toMatchObject({
      state: "connected",
      baseUrl: "https://www.overleaf.com",
      overleafUserId: "ol-manual",
      email: "manual@example.com",
    });
    const row = await getConnectionRow(env.DB, userId);
    expect(row).not.toBeNull();
    expect(row!.cookie_ciphertext).not.toContain("overleaf_session2");
    expect(row!.csrf_ciphertext).not.toContain("csrf-m");
    expect(await decryptCredential(KEY, row!.cookie_ciphertext, cookieAad(userId))).toBe(
      RAW_COOKIE,
    );
    expect(await decryptCredential(KEY, row!.csrf_ciphertext, csrfAad(userId))).toBe("csrf-m");
    // Ciphertext is bound to the owning user: another user's AAD fails.
    await expect(
      decryptCredential(KEY, row!.cookie_ciphertext, cookieAad("someone-else")),
    ).rejects.toThrow();

    // Console API shows the connected identity and the MCP endpoint.
    const { body: consoleInfo } = await getJson<ConsoleInfo>(jar, "/api/console");
    expect(consoleInfo.connection).toMatchObject({
      state: "connected",
      email: "manual@example.com",
      overleafUserId: "ol-manual",
    });
    expect(consoleInfo.mcpResource).toBe(`${BASE}/mcp`);

    // Reconnecting replaces the single per-user connection row (upsert).
    const secondCookie = "overleaf_session2=s%3Asecond-session";
    stubOverleaf({ userId: "ol-manual", email: "manual@example.com", csrf: "csrf-m2" });
    const reconnect = await postJson<{ ok: true }>(jar, "/api/connect/manual", {
      cookie: secondCookie,
    });
    expect(reconnect.response.status).toBe(200);
    const connectionCount = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM overleaf_connections WHERE user_id = ?",
    )
      .bind(userId)
      .first<{ count: number }>();
    expect(connectionCount).toEqual({ count: 1 });
    const replaced = await getConnectionRow(env.DB, userId);
    expect(await decryptCredential(KEY, replaced!.cookie_ciphertext, cookieAad(userId))).toBe(
      secondCookie,
    );

    // Invalid cookie returns a JSON error and does not overwrite the connection.
    stubOverleaf({ status: 401 });
    const invalid = await postJson<{ error: string; message: string }>(
      jar,
      "/api/connect/manual",
      { cookie: "overleaf_session2=expired" },
    );
    expect(invalid.response.status).toBe(400);
    expect(invalid.body.error).toBe("invalid_cookie");
    expect(invalid.body.message).toContain("rejected");
    const statusAfter = await getConnectionStatus(env.DB, userId);
    expect(statusAfter).toMatchObject({ state: "connected", overleafUserId: "ol-manual" });

    // A redirect to /login is also treated as an expired cookie.
    stubOverleaf({ status: 302, location: "https://www.overleaf.com/login" });
    const expired = await postJson<{ error: string; message: string }>(
      jar,
      "/api/connect/manual",
      { cookie: "overleaf_session2=expired" },
    );
    expect(expired.response.status).toBe(400);
    expect(expired.body.message).toContain("redirected to");

    // Empty cookie is rejected before any outbound request.
    const empty = await postJson<{ error: string; message: string }>(
      jar,
      "/api/connect/manual",
      { cookie: "   " },
    );
    expect(empty.response.status).toBe(400);
    expect(empty.body.message).toContain("Paste a Cookie header first");
  });

  it("accepts a bare overleaf_session2 value or a Cookie: prefixed line", async () => {
    const { userId, jar } = await seedConsoleUser();
    stubOverleaf({ userId: "ol-bare", email: "bare@example.com", csrf: "csrf-bare" });

    const bare = await postJson<{ ok: true }>(jar, "/api/connect/manual", {
      cookie: "s%3Abare-session-value",
    });
    expect(bare.response.status).toBe(200);
    const row = await getConnectionRow(env.DB, userId);
    expect(await decryptCredential(KEY, row!.cookie_ciphertext, cookieAad(userId))).toBe(
      "overleaf_session2=s%3Abare-session-value",
    );

    const prefixed = await postJson<{ ok: true }>(jar, "/api/connect/manual", {
      cookie: "Cookie: overleaf_session2=s%3Aprefixed; overleaf.sid=xyz",
    });
    expect(prefixed.response.status).toBe(200);
    const row2 = await getConnectionRow(env.DB, userId);
    expect(await decryptCredential(KEY, row2!.cookie_ciphertext, cookieAad(userId))).toBe(
      "overleaf_session2=s%3Aprefixed; overleaf.sid=xyz",
    );
  });

  it("requires a signed-in session, a matching Origin, and rate limits attempts", async () => {
    const anonymous: Jar = new Map();
    const anon = await postJson<{ error: string }>(anonymous, "/api/connect/manual", {
      cookie: RAW_COOKIE,
    });
    expect(anon.response.status).toBe(401);

    const { jar } = await seedConsoleUser();
    const noOrigin = await postJson<{ error: string }>(
      jar,
      "/api/connect/manual",
      { cookie: RAW_COOKIE },
      { origin: null },
    );
    expect(noOrigin.response.status).toBe(403);
    const wrongOrigin = await postJson<{ error: string }>(
      jar,
      "/api/connect/manual",
      { cookie: RAW_COOKIE },
      { origin: "https://evil.example" },
    );
    expect(wrongOrigin.response.status).toBe(403);

    stubOverleaf({ status: 401 });
    for (let i = 0; i < 10; i++) {
      const attempt = await postJson<{ error: string }>(jar, "/api/connect/manual", {
        cookie: "overleaf_session2=bad",
      });
      expect(attempt.response.status).toBe(400);
    }
    const limited = await postJson<{ error: string }>(jar, "/api/connect/manual", {
      cookie: "overleaf_session2=bad",
    });
    expect(limited.response.status).toBe(429);
    expect(limited.body.error).toBe("rate_limited");
  });

  it("connects inline on the consent page and resumes the OAuth flow", async () => {
    const { jar } = await seedConsoleUser({
      login: "ada",
      email: "ada@example.com",
    });
    const clientId = await registerClient();
    const { verifier, info, authorizePath } = await startAuthorization(jar, clientId);
    expect(info.user).toMatchObject({ login: "ada", email: "ada@example.com" });
    expect(info.connection).toEqual({ state: "none" });

    stubOverleaf({ userId: "ol-ada", email: "writer@example.com", csrf: "csrf-ada" });
    const connect = await postJson<{ ok: true; connection: { state: string } }>(
      jar,
      "/api/connect/manual",
      { cookie: RAW_COOKIE },
    );
    expect(connect.response.status).toBe(200);
    expect(connect.body.connection.state).toBe("connected");

    // Refetching the consent context now shows the connected Overleaf identity.
    const { body: consentInfo } = await getJson<AuthorizeInfo>(
      jar,
      `/api/authorize${authorizePath.slice("/authorize".length)}`,
    );
    expect(consentInfo.connection).toMatchObject({
      state: "connected",
      email: "writer@example.com",
    });
    const approve = await formPost(jar, "/authorize", {
      handle: consentInfo.handle,
      csrf: consentInfo.csrf,
      decision: "approve",
      scope: "mcp",
    });
    expect(approve.status).toBe(302);
    const redirect = new URL(approve.headers.get("Location")!);
    expect(`${redirect.origin}${redirect.pathname}`).toBe(REDIRECT_URI);
    expect(redirect.searchParams.get("state")).toBe(CLIENT_STATE);
    const token = await exchangeCode(clientId, redirect.searchParams.get("code")!, verifier);
    const ping = await callTool(token, "ping");
    expect(ping.isError).toBe(false);
    expect(ping.text).toBe(
      "pong (overleaf-mcp v0.1.0; Overleaf connected as writer@example.com)",
    );
  });
});

describe("console pages and connection management", () => {
  it("disconnects and logs out with same-origin checks", async () => {
    const { userId, jar } = await seedConsoleUser();
    stubOverleaf({ userId: "ol-x", email: "x@example.com" });
    const manual = await postJson<{ ok: true }>(jar, "/api/connect/manual", {
      cookie: RAW_COOKIE,
    });
    expect(manual.response.status).toBe(200);
    expect(await getConnectionStatus(env.DB, userId)).toMatchObject({ state: "connected" });

    const noOrigin = await postJson<{ error: string }>(
      jar,
      "/api/disconnect",
      {},
      { origin: "https://evil.example" },
    );
    expect(noOrigin.response.status).toBe(403);
    expect(await getConnectionStatus(env.DB, userId)).toMatchObject({ state: "connected" });

    const disconnect = await postJson<{ ok: true }>(jar, "/api/disconnect", {});
    expect(disconnect.response.status).toBe(200);
    expect(disconnect.body.ok).toBe(true);
    expect(await getConnectionStatus(env.DB, userId)).toEqual({ state: "none" });

    const logout = await postJson<{ ok: true }>(jar, "/api/logout", {});
    expect(logout.response.status).toBe(200);
    expect(logout.body.ok).toBe(true);
    expect(jar.has("overleaf_mcp_session")).toBe(false);
    const sessions = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM console_sessions WHERE user_id = ?",
    )
      .bind(userId)
      .first<{ count: number }>();
    expect(sessions).toEqual({ count: 0 });
    const afterLogout = await request(jar, "/console");
    expect(afterLogout.status).toBe(302);
    const apiAfterLogout = await request(jar, "/api/console");
    expect(apiAfterLogout.status).toBe(401);
  });
});

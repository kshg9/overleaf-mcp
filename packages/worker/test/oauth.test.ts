import { env, SELF } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cookieAad,
  csrfAad,
  encryptCredential,
  randomToken,
  sha256Base64Url,
  sha256Hex,
} from "../src/crypto";
import { markNeedsReauth, saveEncryptedConnection } from "../src/credentials";
import {
  BASE,
  CLIENT_STATE,
  REDIRECT_URI,
  callTool,
  completeOAuth,
  exchangeCode,
  formPost,
  getJson,
  githubFetch,
  mcpCall,
  overleafProjectHtml,
  parseMcpMessage,
  registerClient,
  request,
  startAuthorization,
  type Jar,
} from "./helpers";
import type { AuthorizeInfo } from "../src/client/api";

const KEY = "test-credential-key-0123456789abcdef0123456789abcdef";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("OAuth gate and discovery", () => {
  it("rejects an unauthenticated MCP request with a discovery challenge", async () => {
    const response = await SELF.fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(response.status).toBe(401);
    const challenge = response.headers.get("www-authenticate");
    expect(challenge).toContain("Bearer");
    expect(challenge).toContain("resource_metadata=");
    expect(challenge).toContain("/.well-known/oauth-protected-resource");
    expect(challenge).toContain('scope="mcp"');
  });

  it("rejects an unknown bearer token", async () => {
    const response = await SELF.fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: {
        Authorization: "Bearer not-a-real-token",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(response.status).toBe(401);
  });

  it("publishes protected resource and authorization server metadata", async () => {
    const resource = await SELF.fetch(`${BASE}/.well-known/oauth-protected-resource/mcp`);
    expect(resource.status).toBe(200);
    const resourceBody = (await resource.json()) as {
      resource: string;
      authorization_servers: string[];
      bearer_methods_supported: string[];
      scopes_supported: string[];
    };
    expect(resourceBody.resource).toBe(`${BASE}/mcp`);
    expect(resourceBody.authorization_servers).toEqual([BASE]);
    expect(resourceBody.bearer_methods_supported).toContain("header");
    expect(resourceBody.scopes_supported).toEqual(["mcp"]);

    const server = await SELF.fetch(`${BASE}/.well-known/oauth-authorization-server`);
    expect(server.status).toBe(200);
    const serverBody = (await server.json()) as {
      issuer: string;
      authorization_endpoint: string;
      token_endpoint: string;
      registration_endpoint: string;
      scopes_supported: string[];
    };
    expect(serverBody.issuer).toBe(BASE);
    expect(serverBody.authorization_endpoint).toBe(`${BASE}/authorize`);
    expect(serverBody.token_endpoint).toBe(`${BASE}/oauth/token`);
    expect(serverBody.registration_endpoint).toBe(`${BASE}/oauth/register`);
    expect(serverBody.scopes_supported).toEqual(["mcp"]);
  });

  it("serves protected resource metadata at the bare well-known path and 404s unmatched well-known paths", async () => {
    const response = await SELF.fetch(`${BASE}/.well-known/oauth-protected-resource`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    const body = (await response.json()) as {
      resource: string;
      authorization_servers: string[];
      bearer_methods_supported: string[];
      resource_name: string;
      scopes_supported: string[];
    };
    expect(body).toEqual({
      resource: `${BASE}/mcp`,
      authorization_servers: [BASE],
      bearer_methods_supported: ["header"],
      resource_name: "overleaf-mcp",
      scopes_supported: ["mcp"],
    });

    const preflight = await SELF.fetch(`${BASE}/.well-known/oauth-protected-resource`, {
      method: "OPTIONS",
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
    expect(preflight.headers.get("access-control-allow-methods")).toContain("GET");

    const head = await SELF.fetch(`${BASE}/.well-known/oauth-protected-resource`, {
      method: "HEAD",
    });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-type")).toContain("application/json");
    expect(await head.text()).toBe("");

    // Stricter clients probing other discovery URLs must get a real 404, not
    // the error page.
    const missing = await SELF.fetch(`${BASE}/.well-known/openid-configuration`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("content-type")).not.toContain("text/html");
    const unknown = await SELF.fetch(`${BASE}/.well-known/oauth-protected-resource/nope`);
    expect(unknown.status).toBe(404);
  });

  it("refuses to serve an origin other than MCP_RESOURCE", async () => {
    const response = await SELF.fetch("http://example.com/mcp");
    expect(response.status).toBe(500);
    expect(await response.text()).toContain("MCP_RESOURCE");
  });
});

describe("MCP server discovery metadata", () => {
  it("publishes identity, icons, and instructions for legacy and modern clients", async () => {
    const jar: Jar = new Map();
    const { accessToken } = await completeOAuth(jar, {
      id: 777,
      login: "metadata",
      email: "metadata@example.com",
    });

    const expectedInfo = {
      name: "overleaf-mcp",
      title: "overleaf-mcp",
      version: "0.1.0",
      description: "Multi-user remote Overleaf MCP service.",
      websiteUrl: `${BASE}/`,
      icons: [
        {
          src: `${BASE}/icon.png`,
          mimeType: "image/png",
          sizes: ["256x256"],
        },
        {
          src: `${BASE}/icon.svg`,
          mimeType: "image/svg+xml",
          sizes: ["any"],
        },
      ],
    };

    const legacy = await mcpCall(accessToken, "initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "test-client", version: "1.0.0" },
    });
    expect(legacy.status, legacy.raw).toBe(200);
    expect(legacy.message.result).toMatchObject({
      protocolVersion: "2025-11-25",
      serverInfo: expectedInfo,
      instructions: expect.stringContaining("NO_OVERLEAF_CONNECTION"),
    });

    const clientMeta = {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "test-client", version: "1.0.0" },
      "io.modelcontextprotocol/clientCapabilities": {},
    };
    const modernHeaders = {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": "server/discover",
    };

    const discoverResponse = await SELF.fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: modernHeaders,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "discover",
        method: "server/discover",
        params: { _meta: clientMeta },
      }),
    });
    expect(discoverResponse.status).toBe(200);
    const discover = parseMcpMessage(await discoverResponse.text());
    expect(discover.result).toMatchObject({
      resultType: "complete",
      supportedVersions: expect.arrayContaining(["2026-07-28"]),
      capabilities: { tools: { listChanged: true } },
      instructions: expect.stringContaining("NO_OVERLEAF_CONNECTION"),
      _meta: { "io.modelcontextprotocol/serverInfo": expectedInfo },
    });

    // Modern responses also carry serverInfo in per-response _meta.
    const listResponse = await SELF.fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: { ...modernHeaders, "Mcp-Method": "tools/list" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "tools",
        method: "tools/list",
        params: { _meta: clientMeta },
      }),
    });
    expect(listResponse.status).toBe(200);
    const listed = parseMcpMessage(await listResponse.text());
    expect(listed.result).toMatchObject({
      _meta: { "io.modelcontextprotocol/serverInfo": expectedInfo },
    });
  });

  it("advertises an interactive compile viewer UI resource", async () => {
    const jar: Jar = new Map();
    const { accessToken } = await completeOAuth(jar, {
      id: 778,
      login: "apps",
      email: "apps@example.com",
    });

    const modernMeta = {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "test-client", version: "1.0.0" },
      "io.modelcontextprotocol/clientCapabilities": {
        extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } },
      },
    };
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2026-07-28",
    };

    const resources = await SELF.fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: { ...headers, "Mcp-Method": "resources/list" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "resources",
        method: "resources/list",
        params: { _meta: modernMeta },
      }),
    });
    expect(resources.status, await resources.clone().text()).toBe(200);
    const listed = parseMcpMessage(await resources.text()).result as {
      resources?: Array<{ uri: string; mimeType?: string }>;
    };
    expect(listed.resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ uri: "ui://overleaf-mcp/compile.html", mimeType: "text/html;profile=mcp-app" }),
      ]),
    );

    const read = await SELF.fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: { ...headers, "Mcp-Method": "resources/read", "Mcp-Name": "ui://overleaf-mcp/compile.html" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "read",
        method: "resources/read",
        params: { uri: "ui://overleaf-mcp/compile.html", _meta: modernMeta },
      }),
    });
    expect(read.status, await read.clone().text()).toBe(200);
    const body = parseMcpMessage(await read.text()).result as {
      contents?: Array<{ text?: string; mimeType?: string }>;
    };
    const html = body.contents?.[0]?.text ?? "";
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Compile viewer");
    expect(html).not.toContain("__COMPILE_APP_HTML__");
  });

  it("serves same-origin SVG and PNG icons without authentication", async () => {
    const svg = await SELF.fetch(`${BASE}/icon.svg`);
    expect(svg.status).toBe(200);
    expect(svg.headers.get("content-type")).toContain("image/svg+xml");
    expect(await svg.text()).toContain("<svg");

    const png = await SELF.fetch(`${BASE}/icon.png`);
    expect(png.status).toBe(200);
    expect(png.headers.get("content-type")).toContain("image/png");
    const bytes = new Uint8Array(await png.arrayBuffer());
    expect(Array.from(bytes.slice(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
  });
});

describe("human sign-in and MCP authorization", () => {
  it("walks through consent, GitHub sign-in, token exchange, and tool calls", async () => {
    const clientId = await registerClient();
    const jar: Jar = new Map();
    const {
      verifier,
      challenge,
      response: pageResponse,
      info,
      authorizePath,
    } = await startAuthorization(jar, clientId);
    expect(pageResponse.status).toBe(200);
    const shellHtml = await pageResponse.text();
    expect(shellHtml).toContain("/assets/app.js");
    expect(shellHtml).toContain("/assets/app.css");
    expect(shellHtml).toContain("AGPL-3.0-or-later");
    expect(pageResponse.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
    expect(pageResponse.headers.get("x-frame-options")).toBe("DENY");

    // Consent API returns the client, redirect host, loopback warning, and scopes.
    expect(info.details.clientName).toBe("Test MCP client");
    expect(info.details.clientDomain).toBeNull();
    expect(info.details.redirectHost).toBe("localhost");
    expect(info.details.redirectIsLoopback).toBe(true);
    expect(info.details.scope).toEqual(["mcp"]);
    expect(info.user).toBeNull();
    expect(info.githubConfigured).toBe(true);
    expect(info.mcpResource).toBe(`${BASE}/mcp`);
    expect(info.authorizePath).toBe(authorizePath);

    // Signed-out consent sends the browser through GitHub sign-in first.
    const startGithub = await request(
      jar,
      `/login/github?next=${encodeURIComponent(authorizePath)}`,
    );
    expect(startGithub.status).toBe(302);
    const githubLocation = new URL(startGithub.headers.get("Location")!);
    expect(`${githubLocation.origin}${githubLocation.pathname}`).toBe(
      "https://github.com/login/oauth/authorize",
    );
    expect(githubLocation.searchParams.get("client_id")).toBe("test-github-client-id");
    expect(githubLocation.searchParams.get("redirect_uri")).toBe(`${BASE}/auth/github/callback`);
    const providerChallenge = githubLocation.searchParams.get("code_challenge")!;
    expect(providerChallenge).toHaveLength(43);
    expect(providerChallenge).not.toBe(challenge);
    expect(githubLocation.searchParams.get("code_challenge_method")).toBe("S256");
    expect(githubLocation.searchParams.get("scope")).toBe("read:user user:email");
    const providerState = githubLocation.searchParams.get("state")!;
    expect(providerState.length).toBeGreaterThan(20);

    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM users").first<{ count: number }>(),
    ).toEqual({ count: 0 });

    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        calls.push(url);
        if (url === "https://github.com/login/oauth/access_token") {
          const body = new URLSearchParams(String(init?.body));
          expect(body.get("code")).toBe("gh-code");
          expect(await sha256Base64Url(body.get("code_verifier")!)).toBe(providerChallenge);
          expect(body.get("client_secret")).toBe("test-github-client-secret");
          return Response.json({ access_token: "gh-access-token", token_type: "bearer" });
        }
        if (url === "https://api.github.com/user") {
          const headers = new Headers(init?.headers);
          expect(headers.get("Authorization")).toBe("Bearer gh-access-token");
          return Response.json({ id: 12345, login: "octocat", email: null });
        }
        if (url === "https://api.github.com/user/emails") {
          return Response.json([{ email: "octocat@example.com", primary: true, verified: true }]);
        }
        throw new Error(`Unexpected outbound fetch: ${url}`);
      }),
    );

    const callback = await request(
      jar,
      `/auth/github/callback?code=gh-code&state=${encodeURIComponent(providerState)}`,
    );
    expect(callback.status).toBe(302);
    const backToConsent = callback.headers.get("Location")!;
    expect(backToConsent.startsWith("/authorize?")).toBe(true);
    expect(jar.has("overleaf_mcp_session")).toBe(true);
    expect(calls).toEqual([
      "https://github.com/login/oauth/access_token",
      "https://api.github.com/user",
      "https://api.github.com/user/emails",
    ]);

    // The signed-in consent context asks for the Overleaf cookie inline before approval.
    const { response: consentResponse, body: consentInfo } = await getJson<AuthorizeInfo>(
      jar,
      `/api/authorize${backToConsent.slice("/authorize".length)}`,
    );
    expect(consentResponse.status).toBe(200);
    expect(consentInfo.user).toMatchObject({ login: "octocat", email: "octocat@example.com" });
    expect(consentInfo.connection).toEqual({ state: "none" });
    expect(consentInfo.handle).toBeTruthy();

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

    const user = await env.DB.prepare(
      "SELECT id, github_id, login, email FROM users",
    ).first<{ id: string; github_id: string; login: string; email: string }>();
    expect(user).toMatchObject({
      github_id: "12345",
      login: "octocat",
      email: "octocat@example.com",
    });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM console_sessions").first<{
        count: number;
      }>(),
    ).toEqual({ count: 1 });
    const sessionRow = await env.DB.prepare(
      "SELECT token_hash FROM console_sessions",
    ).first<{ token_hash: string }>();
    const rawSessionToken = jar.get("overleaf_mcp_session")!;
    expect(sessionRow?.token_hash).toBe(await sha256Hex(rawSessionToken));
    expect(sessionRow?.token_hash).not.toBe(rawSessionToken);

    const accessToken = await exchangeCode(clientId, code, verifier);
    vi.unstubAllGlobals();

    // ping works before Overleaf is connected and reports the state.
    const ping = await callTool(accessToken, "ping");
    expect(ping.isError).toBe(false);
    expect(ping.text).toBe(
      "pong (overleaf-mcp v0.1.0; no Overleaf account connected — connect in the console)",
    );

    // The tool list is the shared 33-tool surface; upload_file is overleaf-mcp-only.
    const listed = await mcpCall(accessToken, "tools/list");
    expect(listed.status).toBe(200);
    const tools = (
      listed.message.result as {
        tools: Array<{
          name: string;
          inputSchema?: { properties?: Record<string, unknown> };
          annotations?: Record<string, unknown>;
        }>;
      }
    ).tools;
    expect(tools).toHaveLength(33);
    expect(tools.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "ping",
        "list_projects",
        "open_project",
        "read_file",
        "edit_file",
        "list_tracked_changes",
        "accept_changes",
        "reject_changes",
        "upload_file",
      ]),
    );
    const upload = tools.find((t) => t.name === "upload_file")!;
    expect(upload.inputSchema?.properties).toHaveProperty("content_base64");
    expect(upload.inputSchema?.properties).not.toHaveProperty("local_path");
    expect(upload.inputSchema?.properties).not.toHaveProperty("url");
    const pingTool = tools.find((t) => t.name === "ping")!;
    expect(pingTool.annotations?.readOnlyHint).toBe(true);
    const readTool = tools.find((t) => t.name === "read_file")!;
    expect(readTool.annotations?.readOnlyHint).toBe(true);
    const deleteTool = tools.find((t) => t.name === "delete_entity")!;
    expect(deleteTool.annotations?.destructiveHint).toBe(true);

    // Without a stored Overleaf session, tools return the explicit no-connection error.
    const unconnected = await callTool(accessToken, "list_projects");
    expect(unconnected.isError).toBe(true);
    expect(unconnected.text).toMatch(/^NO_OVERLEAF_CONNECTION:/);
    expect(unconnected.text).toContain(`${BASE}/console/connect`);

    // Validation errors stay normal tool errors (no core exceptions leak).
    const invalid = await callTool(accessToken, "read_file", { project_id: "x" });
    expect(invalid.isError).toBe(true);

    // Connect Overleaf by saving an encrypted credential, then ping reports it.
    const rawCookie = "overleaf_session2=s%3Avalid-session";
    await saveEncryptedConnection(env.DB, user!.id, {
      baseUrl: "https://www.overleaf.com",
      overleafUserId: "ol-12345",
      email: "writer@example.com",
      cookieCiphertext: await encryptCredential(KEY, rawCookie, cookieAad(user!.id)),
      csrfCiphertext: await encryptCredential(KEY, "csrf-abc", csrfAad(user!.id)),
    });
    const connectedPing = await callTool(accessToken, "ping");
    expect(connectedPing.isError).toBe(false);
    expect(connectedPing.text).toBe(
      "pong (overleaf-mcp v0.1.0; Overleaf connected as writer@example.com)",
    );

    // A successful tool call through the Durable Object uses the decrypted cookie
    // and CSRF token against Overleaf (fetch is stubbed in this isolate).
    const outbound: Array<{ url: string; cookie: string | null; csrf: string | null }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const headers = new Headers(init?.headers);
        outbound.push({
          url,
          cookie: headers.get("Cookie"),
          csrf: headers.get("X-Csrf-Token"),
        });
        if (url === "https://www.overleaf.com/api/project") {
          return Response.json({
            projects: [
              {
                _id: "aaaaaaaaaaaaaaaaaaaaaaaa",
                name: "Test Project",
                lastUpdated: "2026-12-22T10:00:00.000Z",
                archived: false,
                trashed: false,
              },
            ],
          });
        }
        throw new Error(`Unexpected outbound fetch: ${url}`);
      }),
    );
    const projects = await callTool(accessToken, "list_projects", {});
    expect(projects.isError).toBe(false);
    expect(projects.text).toContain("Test Project");
    expect(outbound[0]).toEqual({
      url: "https://www.overleaf.com/api/project",
      cookie: rawCookie,
      csrf: "csrf-abc",
    });

    // A rotated cookie from Set-Cookie is re-encrypted; an Overleaf 302 to /login
    // marks the connection needs_reauth and returns OVERLEAF_REAUTH_REQUIRED.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, {
        status: 302,
        headers: { location: "https://www.overleaf.com/login" },
      })),
    );
    const reauth = await callTool(accessToken, "list_projects", {});
    expect(reauth.isError).toBe(true);
    expect(reauth.text).toMatch(/^OVERLEAF_REAUTH_REQUIRED:/);
    expect(reauth.text).toContain(`${BASE}/console/connect`);
    const status = await env.DB.prepare(
      "SELECT status, needs_reauth_reason FROM overleaf_connections WHERE user_id = ?",
    )
      .bind(user!.id)
      .first<{ status: string; needs_reauth_reason: string }>();
    expect(status?.status).toBe("needs_reauth");
    expect(status?.needs_reauth_reason).toContain("redirected to");

    const expiredPing = await callTool(accessToken, "ping");
    expect(expiredPing.text).toBe(
      "pong (overleaf-mcp v0.1.0; Overleaf session expired — reconnect in the console)",
    );
    const reauthCall = await callTool(accessToken, "list_projects", {});
    expect(reauthCall.isError).toBe(true);
    expect(reauthCall.text).toMatch(/^OVERLEAF_REAUTH_REQUIRED:/);
  });

  it("rejects consent decisions without a matching Origin or signed-in user", async () => {
    const clientId = await registerClient();
    const jar: Jar = new Map();
    const { info } = await startAuthorization(jar, clientId);
    expect(info.user).toBeNull();
    expect(info.githubConfigured).toBe(true);
    const handle = info.handle;

    const crossOrigin = await formPost(
      jar,
      "/authorize",
      { handle, decision: "approve", scope: "mcp" },
      { origin: "https://evil.example" },
    );
    expect(crossOrigin.status).toBe(403);

    const noOrigin = await formPost(
      jar,
      "/authorize",
      { handle, decision: "approve", scope: "mcp" },
      { origin: null },
    );
    expect(noOrigin.status).toBe(403);

    // A fresh handle cannot be approved without a signed-in console session.
    const fresh = await startAuthorization(jar, clientId);
    const approveAnon = await formPost(jar, "/authorize", {
      handle: fresh.info.handle,
      csrf: fresh.info.csrf,
      decision: "approve",
      scope: "mcp",
    });
    expect(approveAnon.status).toBe(401);

    const wrongCsrf = await formPost(jar, "/authorize", {
      handle: fresh.info.handle,
      csrf: "wrong-csrf",
      decision: "approve",
      scope: "mcp",
    });
    expect(wrongCsrf.status).toBe(400);

    const badDecision = await formPost(jar, "/authorize", {
      handle: fresh.info.handle,
      csrf: fresh.info.csrf,
      decision: "something-else",
      scope: "mcp",
    });
    expect(badDecision.status).toBe(400);
  });

  it("lets a signed-in browser approve or deny a client without another GitHub redirect", async () => {
    const jar: Jar = new Map();
    const { accessToken, clientId } = await completeOAuth(jar, {
      id: 777,
      login: "ada",
      email: "ada@example.com",
    });
    expect(await callTool(accessToken, "ping")).toMatchObject({ isError: false });

    // Signed-in approval path: no GitHub fetch, no GitHub redirect.
    const second = await startAuthorization(jar, clientId);
    expect(second.info.user).toMatchObject({ login: "ada", email: "ada@example.com" });
    expect(second.info.connection).toEqual({ state: "none" });
    expect(second.info.details.clientName).toBe("Test MCP client");
    const approve = await formPost(jar, "/authorize", {
      handle: second.info.handle,
      csrf: second.info.csrf,
      decision: "approve",
      scope: "mcp",
    });
    expect(approve.status).toBe(302);
    // Retrying the same approval (double-click/browser retry) returns the same redirect.
    const retry = await formPost(jar, "/authorize", {
      handle: second.info.handle,
      csrf: second.info.csrf,
      decision: "approve",
      scope: "mcp",
    });
    expect(retry.status).toBe(302);
    expect(retry.headers.get("Location")).toBe(approve.headers.get("Location"));
    const redirect = new URL(approve.headers.get("Location")!);
    expect(`${redirect.origin}${redirect.pathname}`).toBe(REDIRECT_URI);
    expect(redirect.searchParams.get("state")).toBe(CLIENT_STATE);
    const token = await exchangeCode(clientId, redirect.searchParams.get("code")!, second.verifier);
    expect((await callTool(token, "ping")).text).toContain("overleaf-mcp");

    // Denial path returns access_denied to the client.
    const third = await startAuthorization(jar, clientId);
    const deny = await formPost(jar, "/authorize", {
      handle: third.info.handle,
      csrf: third.info.csrf,
      decision: "deny",
      scope: "mcp",
    });
    expect(deny.status).toBe(302);
    const denied = new URL(deny.headers.get("Location")!);
    expect(`${denied.origin}${denied.pathname}`).toBe(REDIRECT_URI);
    expect(denied.searchParams.get("error")).toBe("access_denied");
    expect(denied.searchParams.get("state")).toBe(CLIENT_STATE);
  });

  it("keeps per-user Overleaf connections isolated between users", async () => {
    const jarA: Jar = new Map();
    const a = await completeOAuth(jarA, { id: 1001, login: "alice", email: "alice@example.com" });
    const jarB: Jar = new Map();
    const b = await completeOAuth(jarB, { id: 1002, login: "bob", email: "bob@example.com" });

    const userA = await env.DB.prepare("SELECT id FROM users WHERE github_id = ?")
      .bind("1001")
      .first<{ id: string }>();
    const userB = await env.DB.prepare("SELECT id FROM users WHERE github_id = ?")
      .bind("1002")
      .first<{ id: string }>();
    expect(userA!.id).not.toBe(userB!.id);

    // A modern client that declares URL elicitation gets an in-chat reconnect
    // prompt instead of a plain error when no Overleaf cookie is connected.
    const elicitation = await SELF.fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${b.accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2026-07-28",
        "Mcp-Method": "tools/call",
        "Mcp-Name": "list_projects",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "elicit",
        method: "tools/call",
        params: {
          name: "list_projects",
          arguments: {},
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": { name: "test-client", version: "1.0.0" },
            "io.modelcontextprotocol/clientCapabilities": { elicitation: { url: {} } },
          },
        },
      }),
    });
    expect(elicitation.status).toBe(200);
    const elicitationResult = parseMcpMessage(await elicitation.text()).result as {
      resultType?: string;
      inputRequests?: Record<string, { method: string; params: { mode: string; url: string } }>;
      requestState?: string;
    };
    expect(elicitationResult).toMatchObject({ resultType: "input_required", requestState: expect.stringMatching(/^v1\./) });
    expect(elicitationResult.inputRequests?.reconnect).toMatchObject({
      method: "elicitation/create",
      params: { mode: "url", url: `${BASE}/console/connect` },
    });
    expect(elicitationResult.requestState).toMatch(/^v1\./);

    // A forged requestState is rejected (HMAC + user binding).
    const forged = await SELF.fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${b.accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2026-07-28",
        "Mcp-Method": "tools/call",
        "Mcp-Name": "list_projects",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "forged",
        method: "tools/call",
        params: {
          name: "list_projects",
          arguments: {},
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": { name: "test-client", version: "1.0.0" },
            "io.modelcontextprotocol/clientCapabilities": { elicitation: { url: {} } },
          },
          requestState: "v1.forged.signature",
        },
      }),
    });
    expect(forged.status).toBe(200);
    const forgedResult = parseMcpMessage(await forged.text()).result as { isError?: boolean };
    expect(forgedResult.isError).toBe(true);

    await saveEncryptedConnection(env.DB, userA!.id, {
      baseUrl: "https://www.overleaf.com",
      overleafUserId: "ol-alice",
      email: "alice-overleaf@example.com",
      cookieCiphertext: await encryptCredential(KEY, "overleaf_session2=alice", cookieAad(userA!.id)),
      csrfCiphertext: await encryptCredential(KEY, "csrf-alice", csrfAad(userA!.id)),
    });

    const pingA = await callTool(a.accessToken, "ping");
    expect(pingA.text).toContain("Overleaf connected as alice-overleaf@example.com");
    const pingB = await callTool(b.accessToken, "ping");
    expect(pingB.text).toContain("no Overleaf account connected");

    const listB = await callTool(b.accessToken, "list_projects");
    expect(listB.isError).toBe(true);
    expect(listB.text).toMatch(/^NO_OVERLEAF_CONNECTION:/);

    // Reauth on A's row does not affect B.
    await markNeedsReauth(env.DB, userA!.id, "expired");
    const pingA2 = await callTool(a.accessToken, "ping");
    expect(pingA2.text).toContain("Overleaf session expired");
    const pingB2 = await callTool(b.accessToken, "ping");
    expect(pingB2.text).toContain("no Overleaf account connected");

    // Tokens are bound to the user id in their grant props; B's token cannot
    // reach A's connection even if B sends a project-scoped tool call.
    const readB = await callTool(b.accessToken, "read_file", {
      project_id: "aaaaaaaaaaaaaaaaaaaaaaaa",
    });
    expect(readB.isError).toBe(true);
    expect(readB.text).toMatch(/^NO_OVERLEAF_CONNECTION:/);
  });
});

describe("console sign-in via GitHub", () => {
  it("starts and finishes a console login, then shows the console", async () => {
    const jar: Jar = new Map();
    const start = await request(jar, "/login/github?next=%2Fconsole%2Fconnect");
    expect(start.status).toBe(302);
    const githubLocation = new URL(start.headers.get("Location")!);
    expect(`${githubLocation.origin}${githubLocation.pathname}`).toBe(
      "https://github.com/login/oauth/authorize",
    );
    expect(githubLocation.searchParams.get("redirect_uri")).toBe(`${BASE}/auth/github/callback`);
    const state = githubLocation.searchParams.get("state")!;
    expect(jar.has("overleaf_mcp_login_state")).toBe(true);

    vi.stubGlobal(
      "fetch",
      githubFetch({ id: 4242, login: "grace", email: "grace@example.com" }),
    );
    const callback = await request(
      jar,
      `/auth/github/callback?code=gh-code&state=${encodeURIComponent(state)}`,
    );
    vi.unstubAllGlobals();
    expect(callback.status).toBe(302);
    expect(callback.headers.get("Location")).toBe("/console/connect");
    expect(jar.has("overleaf_mcp_session")).toBe(true);

    const consolePage = await request(jar, "/console");
    expect(consolePage.status).toBe(200);
    const html = await consolePage.text();
    expect(html).toContain("/assets/app.js");
    expect(html).toContain("AGPL-3.0-or-later");
    const { response: consoleApi, body: consoleInfo } = await getJson<{
      user: { login: string; email: string | null };
      connection: { state: string };
      mcpResource: string;
    }>(jar, "/api/console");
    expect(consoleApi.status).toBe(200);
    expect(consoleInfo.user).toEqual({ login: "grace", email: "grace@example.com", isAdmin: false });
    expect(consoleInfo.connection).toEqual({ state: "none" });
    expect(consoleInfo.mcpResource).toBe(`${BASE}/mcp`);

    const row = await env.DB.prepare("SELECT login, email FROM users WHERE github_id = ?")
      .bind("4242")
      .first<{ login: string; email: string }>();
    expect(row).toEqual({ login: "grace", email: "grace@example.com" });
  });

  it("handles cancellation, state mismatch, and unsafe next paths", async () => {
    const jar: Jar = new Map();
    const start = await request(jar, "/login/github?next=https%3A%2F%2Fevil.example%2Fsteal");
    const location = new URL(start.headers.get("Location")!);
    const state = location.searchParams.get("state")!;

    // GitHub error → back to login page with message, no user created.
    const cancelled = await request(
      jar,
      `/auth/github/callback?error=access_denied&state=${encodeURIComponent(state)}`,
    );
    expect(cancelled.status).toBe(302);
    expect(cancelled.headers.get("Location")).toBe("/login?error=Sign-in+was+cancelled");
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM users").first<{ count: number }>(),
    ).toEqual({ count: 0 });

    // Replaying a consumed state fails.
    const replay = await request(
      jar,
      `/auth/github/callback?code=gh-code&state=${encodeURIComponent(state)}`,
    );
    expect(replay.status).toBe(400);

    // No state / mismatched cookie fails.
    const mismatch = await request(jar, "/auth/github/callback?code=gh-code&state=wrong");
    expect(mismatch.status).toBe(400);

    // Unsafe next path falls back to /console after a valid login.
    const fresh = new Map<string, string>();
    const start2 = await request(fresh, "/login/github?next=https%3A%2F%2Fevil.example%2Fsteal");
    const state2 = new URL(start2.headers.get("Location")!).searchParams.get("state")!;
    vi.stubGlobal(
      "fetch",
      githubFetch({ id: 4243, login: "linus", email: null, verifiedEmail: "linus@example.com" }),
    );
    const callback2 = await request(
      fresh,
      `/auth/github/callback?code=gh-code&state=${encodeURIComponent(state2)}`,
    );
    vi.unstubAllGlobals();
    expect(callback2.status).toBe(302);
    expect(callback2.headers.get("Location")).toBe("/console");
  });
});

describe("token rotation and outbound request shapes", () => {
  it("re-encrypts rotated Overleaf cookies and sends the CSRF token", async () => {
    const jar: Jar = new Map();
    const { accessToken } = await completeOAuth(jar, {
      id: 5150,
      login: "rotator",
      email: "rotator@example.com",
    });
    const user = await env.DB.prepare("SELECT id FROM users WHERE github_id = ?")
      .bind("5150")
      .first<{ id: string }>();
    await saveEncryptedConnection(env.DB, user!.id, {
      baseUrl: "https://www.overleaf.com",
      overleafUserId: "ol-rotator",
      email: "rotator@example.com",
      cookieCiphertext: await encryptCredential(
        KEY,
        "overleaf_session2=old",
        cookieAad(user!.id),
      ),
      csrfCiphertext: await encryptCredential(KEY, "csrf-rot", csrfAad(user!.id)),
    });

    const seen: Array<{ cookie: string | null; csrf: string | null }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const headers = new Headers(init?.headers);
        seen.push({ cookie: headers.get("Cookie"), csrf: headers.get("X-Csrf-Token") });
        if (url === "https://www.overleaf.com/api/project") {
          return new Response(JSON.stringify({ projects: [] }), {
            status: 200,
            headers: {
              "content-type": "application/json",
              "Set-Cookie": "overleaf_session2=new-rotated; Path=/; HttpOnly; Secure",
            },
          });
        }
        throw new Error(`Unexpected outbound fetch: ${url}`);
      }),
    );

    const first = await callTool(accessToken, "list_projects", {});
    expect(first.isError).toBe(false);
    expect(seen[0]).toEqual({
      cookie: "overleaf_session2=old",
      csrf: "csrf-rot",
    });

    // The rotated cookie was persisted encrypted; a second call uses it.
    const row = await env.DB.prepare(
      "SELECT cookie_ciphertext FROM overleaf_connections WHERE user_id = ?",
    )
      .bind(user!.id)
      .first<{ cookie_ciphertext: string }>();
    expect(row!.cookie_ciphertext).not.toContain("new-rotated");
    const { decryptCredential } = await import("../src/crypto");
    expect(
      await decryptCredential(KEY, row!.cookie_ciphertext, cookieAad(user!.id)),
    ).toBe("overleaf_session2=new-rotated");

    const second = await callTool(accessToken, "list_projects", {});
    expect(second.isError).toBe(false);
    expect(seen[1]).toEqual({
      cookie: "overleaf_session2=new-rotated",
      csrf: "csrf-rot",
    });
  });
});

// Keep helpers referenced so noUnusedLocals-style refactors notice imports.
void randomToken;
void overleafProjectHtml;

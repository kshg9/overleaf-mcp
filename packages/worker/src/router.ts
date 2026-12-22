// Every route except /mcp and the OAuth provider's own endpoints (/oauth/*,
// /.well-known/*). Page routes serve the SolidJS shell; /api/* serves JSON.

import { handleAuthorizeApi, handleAuthorizePost } from "./authorize";
import {
  handleConnectManualApi,
  handleConnectShell,
  handleConsoleApi,
  handleConsoleShell,
  handleDisconnectApi,
  handleHomeShell,
  handleLoginShell,
  handleLogoutApi,
  handleSessionApi,
} from "./console";
import { errorPage, spaResponse } from "./html";
import { jsonResponse, textResponse } from "./responses";
import { finishConsoleLogin, startConsoleLogin } from "./login";

function methodNotAllowed(allow: string): Response {
  return new Response("Method not allowed\n", {
    status: 405,
    headers: { Allow: allow, "Content-Type": "text/plain; charset=utf-8" },
  });
}

export async function handleDefaultRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method;

  // Static assets are normally served by Cloudflare before the Worker; this
  // fallback also serves them in local/test environments through the binding.
  if (pathname.startsWith("/assets/")) {
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return textResponse("Not found\n", 404);
  }

  if (pathname === "/") {
    if (method !== "GET" && method !== "HEAD") return methodNotAllowed("GET, HEAD");
    return handleHomeShell(request, env);
  }

  if (pathname === "/healthz") {
    if (method !== "GET") return methodNotAllowed("GET");
    return textResponse("ok\n");
  }

  // Console sign-in.
  if (pathname === "/login") {
    if (method !== "GET") return methodNotAllowed("GET");
    return handleLoginShell(request, env);
  }
  if (pathname === "/login/github") {
    if (method !== "GET") return methodNotAllowed("GET");
    return startConsoleLogin(request, env);
  }
  if (pathname === "/auth/github/callback") {
    if (method !== "GET") return methodNotAllowed("GET");
    return finishConsoleLogin(request, env);
  }

  // OAuth consent page (MCP clients are sent here by workers-oauth-provider).
  if (pathname === "/authorize") {
    if (method === "GET") return spaResponse(env, "Authorize");
    if (method === "POST") return handleAuthorizePost(request, env);
    return methodNotAllowed("GET, POST");
  }

  // Console pages (shell; the SolidJS app fetches /api/console).
  if (pathname === "/console") {
    if (method !== "GET") return methodNotAllowed("GET");
    return handleConsoleShell(request, env);
  }
  if (pathname === "/console/connect") {
    if (method !== "GET") return methodNotAllowed("GET");
    return handleConnectShell(request, env);
  }

  // JSON API used by the SolidJS client.
  if (pathname === "/api/session") {
    if (method !== "GET") return methodNotAllowed("GET");
    return handleSessionApi(request, env);
  }
  if (pathname === "/api/console") {
    if (method !== "GET") return methodNotAllowed("GET");
    return handleConsoleApi(request, env);
  }
  if (pathname === "/api/authorize") {
    if (method !== "GET") return methodNotAllowed("GET");
    return handleAuthorizeApi(request, env);
  }
  if (pathname === "/api/connect/manual") {
    if (method !== "POST") return methodNotAllowed("POST");
    return handleConnectManualApi(request, env);
  }
  if (pathname === "/api/disconnect") {
    if (method !== "POST") return methodNotAllowed("POST");
    return handleDisconnectApi(request, env);
  }
  if (pathname === "/api/logout") {
    if (method !== "POST") return methodNotAllowed("POST");
    return handleLogoutApi(request, env);
  }
  if (pathname.startsWith("/api/")) {
    return jsonResponse({ error: "not_found", message: "Unknown API route." }, 404);
  }

  if (method === "GET" || method === "HEAD") {
    return errorPage(env, "Not found", "There is nothing at this address.", 404);
  }
  return textResponse("Not found\n", 404);
}

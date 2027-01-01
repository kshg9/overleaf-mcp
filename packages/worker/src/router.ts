// Every route except /mcp and the OAuth provider's own endpoints (/oauth/*,
// /.well-known/*). Page routes serve the SolidJS shell; /api/* serves JSON.

import {
  handleAdminInviteRevokeApi,
  handleAdminInvitesCreateApi,
  handleAdminInvitesListApi,
  handleAdminInvitesShell,
  handleAdminUserRevokeApi,
} from "./admin";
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
import { jsonError } from "./http";
import { jsonResponse, redirectResponse, textResponse } from "./responses";
import { finishConsoleLogin, startConsoleLogin } from "./login";

function methodNotAllowed(allow: string): Response {
  return new Response("Method not allowed\n", {
    status: 405,
    headers: { Allow: allow, "Content-Type": "text/plain; charset=utf-8" },
  });
}

function decodePathSegment(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** The single OAuth scope overleaf-mcp issues. Shared with the provider wiring in index.ts. */
export const MCP_SCOPES = ["mcp"];

/**
 * RFC 9728 protected resource metadata served at the bare well-known path.
 * The OAuth provider only answers the canonical URL it constructs from
 * resourceMetadata.resource (/.well-known/oauth-protected-resource/mcp), but
 * some MCP clients (e.g. Sarvam Cowork) probe the prefix path directly, so the
 * Worker entrypoint answers it before delegating to the provider. The path
 * needs no auth: it only repeats endpoints the provider already publishes.
 */
export function handleProtectedResourceWellKnown(
  request: Request,
  env: Env,
  resourceName: string,
): Response {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "Access-Control-Allow-Headers": "*",
        "Access-Control-Max-Age": "86400",
      },
    });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return methodNotAllowed("GET, HEAD, OPTIONS");
  }
  const body = JSON.stringify({
    resource: env.MCP_RESOURCE,
    authorization_servers: [new URL(env.MCP_RESOURCE).origin],
    bearer_methods_supported: ["header"],
    resource_name: resourceName,
    scopes_supported: MCP_SCOPES,
  });
  return new Response(request.method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function handleDefaultRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method;

  // Anything else under /.well-known/ is the OAuth provider's namespace
  // (oauth-authorization-server, oauth-protected-resource/<resource>).
  // Unmatched paths must 404 as JSON-RPC/HTML-discovering clients expect,
  // never fall through to the error page.
  if (pathname.startsWith("/.well-known/")) {
    return textResponse("Not found\n", 404);
  }

  // Static assets are normally served by Cloudflare before the Worker; this
  // fallback also serves them in local/test environments through the binding.
  if (
    pathname.startsWith("/assets/") ||
    pathname === "/icon.svg" ||
    pathname === "/icon.png" ||
    pathname === "/favicon.ico"
  ) {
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

  // Short invite links: /invite/<token> -> /login?invite=<token>
  const inviteMatch = /^\/invite\/([^/]+)$/.exec(pathname);
  if (inviteMatch) {
    if (method !== "GET") return methodNotAllowed("GET");
    const token = decodePathSegment(inviteMatch[1]!);
    if (token === null) return textResponse("Bad request\n", 400);
    return redirectResponse(`/login?invite=${encodeURIComponent(token)}`);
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
    if (method === "GET") return spaResponse(env, "Authorize · overleaf-mcp");
    if (method === "POST") return handleAuthorizePost(request, env);
    return methodNotAllowed("GET, POST");
  }

  if (pathname === "/invite-required") {
    if (method !== "GET") return methodNotAllowed("GET");
    return spaResponse(env, "Invite required · overleaf-mcp");
  }

  // Dev-only craft lab shell; the route is registered only in lab builds.
  if (pathname === "/lab") {
    if (method !== "GET") return methodNotAllowed("GET");
    return spaResponse(env, "Lab · overleaf-mcp");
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
  if (pathname === "/admin" || pathname === "/admin/invites") {
    if (method !== "GET") return methodNotAllowed("GET");
    return handleAdminInvitesShell(request, env);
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
  if (pathname === "/api/admin/invites") {
    if (method === "GET") return handleAdminInvitesListApi(request, env);
    if (method === "POST") return handleAdminInvitesCreateApi(request, env);
    return methodNotAllowed("GET, POST");
  }
  const adminRevokeMatch = /^\/api\/admin\/invites\/([^/]+)\/revoke$/.exec(pathname);
  if (adminRevokeMatch) {
    if (method !== "POST") return methodNotAllowed("POST");
    const inviteId = decodePathSegment(adminRevokeMatch[1]!);
    if (inviteId === null) return jsonError("invalid_request", "Malformed invite id.", 400);
    return handleAdminInviteRevokeApi(request, env, inviteId);
  }
  const adminRevokeUserMatch = /^\/api\/admin\/users\/([^/]+)\/revoke$/.exec(pathname);
  if (adminRevokeUserMatch) {
    if (method !== "POST") return methodNotAllowed("POST");
    const userId = decodePathSegment(adminRevokeUserMatch[1]!);
    if (userId === null) return jsonError("invalid_request", "Malformed user id.", 400);
    return handleAdminUserRevokeApi(request, env, userId);
  }
  if (pathname.startsWith("/api/")) {
    return jsonResponse({ error: "not_found", message: "Unknown API route." }, 404);
  }

  if (method === "GET" || method === "HEAD") {
    return errorPage(env, "Not found", "There is nothing at this address.", 404);
  }
  return textResponse("Not found\n", 404);
}

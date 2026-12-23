// JSON API and page-shell handlers for the SolidJS console: session info,
// console state, cookie-paste Connect Overleaf, disconnect, and logout.
// Every state-changing API call checks the Origin header and requires the
// signed-in console session.

import { OverleafAuthError, OverleafUnavailableError } from "@overleaf-mcp/core";
import { CredentialConfigError } from "./crypto";
import { hasValidOrigin } from "./cookies";
import {
  deleteConnection,
  getConnectionStatus,
  saveEncryptedConnection,
  validateAndEncryptCookie,
} from "./credentials";
import { spaResponse } from "./html";
import { isAdminUser } from "./invites";
import { jsonResponse, redirectResponse } from "./responses";
import { isGitHubConfigured } from "./providers";
import { allowRate } from "./rateLimit";
import { clearSessionCookie, deleteSession, getSessionUser } from "./session";
import { notifyCredentialChanged } from "./user-session-runtime";

async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

function unauthorized(): Response {
  return jsonResponse({ error: "unauthorized", message: "Sign in required." }, 401);
}

function invalidOrigin(): Response {
  return jsonResponse(
    { error: "invalid_origin", message: "The request origin did not match." },
    403,
  );
}

export function handleHomeShell(_request: Request, env: Env): Response {
  return spaResponse(env, "overleaf-mcp");
}

export function handleLoginShell(_request: Request, env: Env): Response {
  return spaResponse(env, "Sign in · overleaf-mcp");
}

export async function handleConsoleShell(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env);
  if (!user) return redirectResponse("/login?next=%2Fconsole");
  return spaResponse(env, "Console · overleaf-mcp");
}

export async function handleConnectShell(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env);
  if (!user) {
    const url = new URL(request.url);
    const back = `${url.pathname}${url.search}`;
    return redirectResponse(`/login?next=${encodeURIComponent(back)}`);
  }
  return spaResponse(env, "Connect Overleaf · overleaf-mcp");
}

/** GET /api/session: public session summary for the landing and login pages. */
export async function handleSessionApi(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env);
  return jsonResponse({
    user: user ? { login: user.login, email: user.email, isAdmin: isAdminUser(user, env) } : null,
    githubConfigured: isGitHubConfigured(env),
    mcpResource: env.MCP_RESOURCE,
  });
}

/** GET /api/console: signed-in user, Overleaf connection status, MCP URL. */
export async function handleConsoleApi(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env);
  if (!user) return unauthorized();
  const connection = await getConnectionStatus(env.DB, user.id);
  return jsonResponse({
    user: { login: user.login, email: user.email, isAdmin: isAdminUser(user, env) },
    connection,
    mcpResource: env.MCP_RESOURCE,
  });
}

/** POST /api/connect/manual: validate, encrypt, and save a pasted cookie. */
export async function handleConnectManualApi(request: Request, env: Env): Promise<Response> {
  if (!hasValidOrigin(request)) return invalidOrigin();
  const user = await getSessionUser(request, env);
  if (!user) return unauthorized();
  if (!(await allowRate(env.DB, `connect-manual:${user.id}`, 10, 600))) {
    return jsonResponse(
      { error: "rate_limited", message: "Too many connection attempts. Wait a few minutes and try again." },
      429,
    );
  }
  const body = await readJsonObject(request);
  const cookie = body && typeof body.cookie === "string" ? body.cookie.trim() : "";
  if (!cookie) {
    return jsonResponse({ error: "invalid_request", message: "Paste a Cookie header first." }, 400);
  }
  try {
    const validated = await validateAndEncryptCookie(env, user.id, cookie);
    await saveEncryptedConnection(env.DB, user.id, {
      baseUrl: validated.identity.baseUrl,
      overleafUserId: validated.identity.userId,
      email: validated.identity.userEmail || null,
      cookieCiphertext: validated.cookieCiphertext,
      csrfCiphertext: validated.csrfCiphertext,
    });
    await notifyCredentialChanged(env, user.id);
    const connection = await getConnectionStatus(env.DB, user.id);
    return jsonResponse({ ok: true, connection });
  } catch (error) {
    if (error instanceof OverleafAuthError) {
      return jsonResponse({ error: "invalid_cookie", message: error.message }, 400);
    }
    if (error instanceof OverleafUnavailableError) {
      return jsonResponse({ error: "overleaf_unavailable", message: error.message }, 502);
    }
    if (error instanceof CredentialConfigError) {
      console.error("Overleaf credential storage is not configured");
      return jsonResponse(
        { error: "server_configuration", message: "Credential storage is not configured on this server." },
        500,
      );
    }
    const message = error instanceof Error ? error.message : "The Overleaf cookie could not be validated.";
    return jsonResponse({ error: "invalid_cookie", message }, 400);
  }
}

/** POST /api/disconnect: remove the stored Overleaf credential. */
export async function handleDisconnectApi(request: Request, env: Env): Promise<Response> {
  if (!hasValidOrigin(request)) return invalidOrigin();
  const user = await getSessionUser(request, env);
  if (!user) return unauthorized();
  await deleteConnection(env.DB, user.id);
  await notifyCredentialChanged(env, user.id);
  return jsonResponse({ ok: true });
}

/** POST /api/logout: end the console session and clear its cookie. */
export async function handleLogoutApi(request: Request, env: Env): Promise<Response> {
  if (!hasValidOrigin(request)) return invalidOrigin();
  await deleteSession(request, env);
  const headers = new Headers();
  headers.append("Set-Cookie", clearSessionCookie(request));
  return jsonResponse({ ok: true }, 200, headers);
}

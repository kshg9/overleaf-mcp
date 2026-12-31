// OAuth 2.1 consent: GET /api/authorize returns the consent context for the
// SolidJS page (client, publisher domain, redirect host, loopback warning,
// scopes, handle, signed-in user, Overleaf connection state). POST /authorize
// handles the approve/deny form submission and redirects to the MCP client.
//
// Consent transactions live in D1 (strongly consistent, unlike KV) under a
// hashed random handle and are bound to the form with a separate CSRF token.
// Approval does not depend on a browser cookie surviving popups, embedded
// webviews, or long pauses, and retries return the same redirect.

import {
  AuthorizationError,
  CimdFetchError,
  authorizationErrorRedirect,
  type AuthRequest,
} from "@cloudflare/workers-oauth-provider";
import { hasValidOrigin } from "./cookies";
import { getConnectionStatus } from "./credentials";
import { randomToken, sha256Hex } from "./crypto";
import { errorPage } from "./html";
import { jsonResponse, redirectResponse } from "./responses";
import { allowRate, clientIp } from "./rateLimit";
import { isGitHubConfigured } from "./providers";
import { getSessionUser } from "./session";

const CONSENT_TTL_SECONDS = 30 * 60;
const COMPLETED_RETRY_TTL_MS = 60 * 1000;
const CLIENT_METADATA_ERROR = "This app could not be verified. Try starting again from your app.";

interface ConsentRow {
  handle_hash: string;
  csrf_hash: string;
  request_json: string;
  expires_at: number;
  completed_redirect: string | null;
}

type ConsentFailure =
  | { type: "authorization"; description: string; redirectTo?: string }
  | { type: "client_metadata" };

function classifyConsentFailure(error: unknown): ConsentFailure {
  if (error instanceof AuthorizationError) {
    return {
      type: "authorization",
      description: error.description,
      ...(error.redirectTo ? { redirectTo: error.redirectTo } : {}),
    };
  }
  if (error instanceof CimdFetchError) {
    console.warn("Client metadata fetch failed", error.metadataUrl, error.detail);
    return { type: "client_metadata" };
  }
  throw error;
}

function authApiError(error: unknown): Response {
  const failure = classifyConsentFailure(error);
  if (failure.type === "client_metadata") {
    return jsonResponse({ error: "client_metadata_error", message: CLIENT_METADATA_ERROR }, 400);
  }
  return jsonResponse(
    {
      error: "authorization_error",
      message: failure.description,
      ...(failure.redirectTo ? { redirectTo: failure.redirectTo } : {}),
    },
    400,
  );
}

function authError(env: Env, error: unknown): Response {
  const failure = classifyConsentFailure(error);
  if (failure.type === "client_metadata") {
    return errorPage(env, "Authorization error", CLIENT_METADATA_ERROR);
  }
  if (failure.redirectTo) return redirectResponse(failure.redirectTo);
  return errorPage(env, "Authorization error", failure.description);
}

/** GET /api/authorize?...: consent context for the SolidJS consent page. */
export async function handleAuthorizeApi(request: Request, env: Env): Promise<Response> {
  try {
    if (!(await allowRate(env.DB, `authorize:${clientIp(request)}`, 120, 600))) {
      return jsonResponse(
        {
          error: "rate_limited",
          message: "Too many authorization attempts. Wait a few minutes and try again.",
        },
        429,
      );
    }
    const oauth = env.OAUTH_PROVIDER;
    const authRequest = await oauth.parseAuthRequest(request);
    const details = await oauth.describeConsent(authRequest);
    const user = await getSessionUser(request, env);
    const connection = user ? await getConnectionStatus(env.DB, user.id) : null;
    const url = new URL(request.url);
    const authorizePath = `/authorize${url.search}`;

    const handle = randomToken(32);
    const csrf = randomToken(32);
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM consent_transactions WHERE expires_at < ?").bind(now),
      env.DB.prepare(
        `INSERT INTO consent_transactions (handle_hash, csrf_hash, request_json, expires_at)
         VALUES (?, ?, ?, ?)`,
      ).bind(
        await sha256Hex(handle),
        await sha256Hex(csrf),
        JSON.stringify(authRequest),
        now + CONSENT_TTL_SECONDS * 1000,
      ),
    ]);

    return jsonResponse({
      details: {
        clientName: details.clientName,
        clientDomain: details.clientDomain ?? null,
        redirectHost: details.redirectHost,
        redirectIsLoopback: details.redirectIsLoopback,
        scope: details.scope,
      },
      handle,
      csrf,
      user: user ? { login: user.login, email: user.email } : null,
      connection,
      githubConfigured: isGitHubConfigured(env),
      authorizePath,
      mcpResource: env.MCP_RESOURCE,
    });
  } catch (error) {
    return authApiError(error);
  }
}

/** POST /authorize: approve or deny the consent transaction (form POST). */
export async function handleAuthorizePost(request: Request, env: Env): Promise<Response> {
  if (!hasValidOrigin(request)) {
    return errorPage(env, "Invalid request", "The request origin did not match.", 403);
  }
  try {
    const form = await request.formData().catch(() => null);
    if (!form) return errorPage(env, "Invalid request", "Expected a form submission.", 400);
    const handle = String(form.get("handle") ?? "");
    const csrf = String(form.get("csrf") ?? "");
    const decision = String(form.get("decision") ?? "");
    if (!handle || !csrf) {
      return errorPage(env, "Invalid request", "Missing consent transaction.", 400);
    }

    const handleHash = await sha256Hex(handle);
    const row = await env.DB.prepare(
      `SELECT handle_hash, csrf_hash, request_json, expires_at, completed_redirect
         FROM consent_transactions WHERE handle_hash = ?`,
    )
      .bind(handleHash)
      .first<ConsentRow>();
    if (!row) {
      return errorPage(
        env,
        "Authorization expired",
        "This authorization expired or was already used; start again from your app.",
        400,
      );
    }
    if (row.expires_at <= Date.now()) {
      await env.DB.prepare("DELETE FROM consent_transactions WHERE handle_hash = ?")
        .bind(handleHash)
        .run();
      return errorPage(
        env,
        "Authorization expired",
        "This authorization expired; start again from your app.",
        400,
      );
    }
    if ((await sha256Hex(csrf)) !== row.csrf_hash) {
      return errorPage(
        env,
        "Authorization error",
        "This authorization was not started in this browser; start again",
        400,
      );
    }
    if (row.completed_redirect) {
      return redirectResponse(row.completed_redirect);
    }

    let authRequest: AuthRequest;
    try {
      authRequest = JSON.parse(row.request_json) as AuthRequest;
    } catch {
      return errorPage(
        env,
        "Authorization error",
        "This authorization was invalid; start again.",
        400,
      );
    }

    const oauth = env.OAUTH_PROVIDER;
    let redirectTo: string;
    if (decision === "deny") {
      redirectTo = authorizationErrorRedirect(authRequest, "access_denied");
    } else if (decision === "approve") {
      const user = await getSessionUser(request, env);
      if (!user) {
        return errorPage(
          env,
          "Sign-in required",
          "Your sign-in session has expired. Start again from your app.",
          401,
        );
      }
      const completed = await oauth.completeAuthorization({
        request: authRequest,
        userId: user.id,
        metadata: { login: user.login },
        scope: authRequest.scope,
        props: { userId: user.id },
      });
      redirectTo = completed.redirectTo;
    } else {
      return errorPage(env, "Invalid request", "The consent decision was not understood.", 400);
    }

    await env.DB.prepare(
      `UPDATE consent_transactions
          SET completed_redirect = ?, expires_at = ?
        WHERE handle_hash = ?`,
    )
      .bind(redirectTo, Date.now() + COMPLETED_RETRY_TTL_MS, handleHash)
      .run();
    return redirectResponse(redirectTo);
  } catch (error) {
    return authError(env, error);
  }
}

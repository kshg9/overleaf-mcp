// Console sign-in with GitHub (separate from the MCP OAuth grant). The same
// GitHub callback serves both console login and MCP authorization; the state
// cookie identifies the console flow.

import { clearCookie, readCookie, serializeCookie } from "./cookies";
import { randomToken, sha256Base64Url } from "./crypto";
import { errorPage } from "./html";
import { redirectResponse } from "./responses";
import {
  ProviderAuthError,
  buildGitHubAuthorizeUrl,
  exchangeGitHubCode,
  fetchGitHubProfile,
  isGitHubConfigured,
} from "./providers";
import { isAdminIdentity, isInviteOnly, maxUsersLimit } from "./invites";
import { clientIp, allowRate } from "./rateLimit";
import { createSession, sessionCookie } from "./session";
import { signInOrRegisterUser } from "./users";

const LOGIN_STATE_COOKIE = "overleaf_mcp_login_state";
const LOGIN_TTL_SECONDS = 10 * 60;

interface ConsoleLoginRecord {
  verifier: string;
  next: string;
  invite?: string;
}

/** Only allow redirects back to a local path or /authorize query on this site. */
export function safeNextPath(next: string | null, fallback = "/console"): string {
  if (!next || next.length > 2000) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  if (/[\u0000-\u001f]/.test(next)) return fallback;
  return next;
}

/** GET /login/github?next=: start console sign-in through GitHub. */
export async function startConsoleLogin(request: Request, env: Env): Promise<Response> {
  if (!isGitHubConfigured(env)) {
    return errorPage(env, "Sign-in unavailable", "GitHub sign-in is not configured.", 503);
  }
  if (!(await allowRate(env.DB, `login-start:${clientIp(request)}`, 30, 600))) {
    return errorPage(env, "Too many requests", "Too many sign-in attempts. Wait a few minutes and try again.", 429);
  }
  const url = new URL(request.url);
  const next = safeNextPath(url.searchParams.get("next"), "/console");
  const invite = url.searchParams.get("invite")?.trim() || undefined;
  const state = randomToken(16);
  const verifier = randomToken(32);
  const record: ConsoleLoginRecord = { verifier, next, ...(invite ? { invite } : {}) };
  await env.OAUTH_KV.put(`console-login:${state}`, JSON.stringify(record), {
    expirationTtl: LOGIN_TTL_SECONDS,
  });

  const headers = new Headers();
  headers.append(
    "Set-Cookie",
    serializeCookie(LOGIN_STATE_COOKIE, state, request, { maxAgeSeconds: LOGIN_TTL_SECONDS }),
  );
  headers.set(
    "Location",
    buildGitHubAuthorizeUrl(env, {
      state,
      codeChallenge: await sha256Base64Url(verifier),
    }),
  );
  headers.set("Cache-Control", "no-store");
  return new Response(null, { status: 302, headers });
}

export async function finishConsoleLogin(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const cookieState = readCookie(request.headers.get("Cookie"), LOGIN_STATE_COOKIE);
  const clearStateCookie = clearCookie(LOGIN_STATE_COOKIE, request);

  if (!state || state !== cookieState) {
    return errorPage(env, "Sign-in failed", "The sign-in state did not match. Start again.");
  }
  const raw = await env.OAUTH_KV.get(`console-login:${state}`);
  await env.OAUTH_KV.delete(`console-login:${state}`);
  if (!raw) {
    return errorPage(env, "Sign-in expired", "This sign-in attempt expired. Start again.");
  }

  let record: ConsoleLoginRecord;
  try {
    const parsed = JSON.parse(raw) as Partial<ConsoleLoginRecord>;
    if (typeof parsed.verifier !== "string" || typeof parsed.next !== "string") {
      throw new Error("Invalid login record");
    }
    record = {
      verifier: parsed.verifier,
      next: parsed.next,
      ...(typeof parsed.invite === "string" && parsed.invite ? { invite: parsed.invite } : {}),
    };
  } catch {
    return errorPage(env, "Sign-in failed", "The sign-in state was invalid. Start again.");
  }

  if (url.searchParams.get("error")) {
    const headers = new Headers();
    headers.append("Set-Cookie", clearStateCookie);
    return redirectResponse("/login?error=Sign-in+was+cancelled", headers);
  }
  const code = url.searchParams.get("code");
  if (!code) {
    return errorPage(env, "Sign-in failed", "GitHub did not return an authorization code.");
  }

  try {
    const accessToken = await exchangeGitHubCode(env, {
      code,
      codeVerifier: record.verifier,
    });
    const profile = await fetchGitHubProfile(accessToken);
    const result = await signInOrRegisterUser(env.DB, profile, {
      inviteOnly: isInviteOnly(env),
      inviteToken: record.invite,
      maxUsers: maxUsersLimit(env),
      isAdmin: isAdminIdentity(profile, env),
    });
    if (!result.ok) {
      const response = errorPage(env, "Invite required", result.error, 403);
      response.headers.append("Set-Cookie", clearStateCookie);
      return response;
    }
    const sessionToken = await createSession(env.DB, result.user.id);

    const headers = new Headers();
    headers.append("Set-Cookie", clearStateCookie);
    headers.append("Set-Cookie", sessionCookie(request, sessionToken));
    return redirectResponse(safeNextPath(record.next), headers);
  } catch (error) {
    if (error instanceof ProviderAuthError) {
      return errorPage(env, "Sign-in failed", error.message);
    }
    console.error("Console sign-in failed", error);
    return errorPage(env, "Sign-in failed", "Something went wrong while signing in. Try again.", 500);
  }
}

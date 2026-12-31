// Cookie normalization and session validation against typst.app.

import { generateClientId } from "./client-id.js";
import { TypstApiError, TypstAuthError, TypstUnavailableError } from "./errors.js";
import { SESSION_QUERY } from "./graphql.js";
import type { TypstIdentity, TypstSessionUser } from "./types.js";

export const DEFAULT_TYPST_API_BASE_URL = "https://api.typst.app";
export const TYPST_SESSION_COOKIE = "__Http-typst-session";

export type TypstFetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Build the headers typst.app requires on every /v1/* API request. */
export function typstApiHeaders(cookie: string, clientId: string): Record<string, string> {
  return {
    "X-Typst-Preflight": "true",
    "X-Typst-Client-Id": clientId,
    Cookie: cookie,
  };
}

/**
 * Accept the common ways a typst.app session is copied:
 * - the full Cookie request header (`__Http-typst-session=...; ...`)
 * - a line copied with the `Cookie:` prefix
 * - only the `__Http-typst-session` cookie value
 */
export function normalizeTypstCookieInput(raw: string): string {
  let value = raw.trim();
  if (/^cookie\s*:/i.test(value)) {
    value = value.replace(/^cookie\s*:/i, "").trim();
  }
  if (value && !value.includes("=")) {
    value = `${TYPST_SESSION_COOKIE}=${value}`;
  }
  return value;
}

function hasTypstSessionCookie(cookie: string): boolean {
  return cookie
    .split(";")
    .map((part) => part.trim())
    .some((part) => part.startsWith(`${TYPST_SESSION_COOKIE}=`) || part.startsWith("typst-session="));
}

export interface ValidateTypstCookieOptions {
  baseUrl?: string;
  fetch?: TypstFetch;
}

/**
 * Validate a raw typst.app Cookie header against the GraphQL API and extract
 * the signed-in user identity. Used at Connect Typst time and when loading a
 * fresh session.
 */
export async function validateTypstCookie(
  cookie: string,
  options: ValidateTypstCookieOptions = {},
): Promise<TypstIdentity> {
  const baseUrl = (options.baseUrl ?? DEFAULT_TYPST_API_BASE_URL).replace(/\/+$/, "");
  const fetchFn: TypstFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  if (!hasTypstSessionCookie(cookie)) {
    throw new TypstAuthError(
      `The pasted cookie does not contain a ${TYPST_SESSION_COOKIE} cookie.`,
    );
  }

  let res: Response;
  try {
    res = await fetchFn(`${baseUrl}/v1/graphql`, {
      method: "POST",
      redirect: "manual",
      headers: {
        ...typstApiHeaders(cookie, generateClientId()),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: SESSION_QUERY, variables: {} }),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new TypstUnavailableError(`Could not reach typst.app: ${msg}`);
  }

  if (res.status === 401 || res.status === 403) {
    throw new TypstAuthError(
      `typst.app rejected the session cookie (HTTP ${res.status}). ` +
        "The cookie is likely expired — reconnect Typst in the console.",
    );
  }
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get("location") ?? "";
    throw new TypstAuthError(
      `typst.app redirected the session request to ${location || "sign-in"}. ` +
        "The cookie is likely expired — reconnect Typst in the console.",
    );
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new TypstApiError(
      res.status,
      [],
      `typst.app session check failed (HTTP ${res.status})${text ? `: ${text.slice(0, 200)}` : ""}`,
      text,
    );
  }

  let payload: {
    data?: { user?: TypstSessionUser | null };
    errors?: Array<{ message?: string }>;
  };
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    throw new TypstAuthError("typst.app returned an unexpected response while validating the cookie.");
  }
  if (payload.errors && payload.errors.length > 0) {
    const message = payload.errors
      .map((error) => error.message ?? "unknown GraphQL error")
      .join("; ");
    throw new TypstAuthError(
      `typst.app rejected the session cookie: ${message}. Reconnect Typst in the console.`,
    );
  }
  const user = payload.data?.user;
  if (!user || typeof user.id !== "string" || user.id.length === 0) {
    throw new TypstAuthError(
      "The typst.app session is not signed in. Paste a fresh cookie from a signed-in browser.",
    );
  }

  return {
    baseUrl,
    cookie,
    userId: user.id,
    userEmail: user.email?.address ?? "",
    ...(user.name ? { name: user.name } : {}),
  };
}

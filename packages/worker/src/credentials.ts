// D1-backed storage for the encrypted Overleaf session credential, plus the
// hooks the Durable Object's SessionContext needs.

import {
  OverleafAuthError,
  validateCookie,
  type ConnectionSummary,
  type Identity,
} from "@overleaf-mcp/core";
import {
  cookieAad,
  csrfAad,
  decryptCredential,
  encryptCredential,
} from "./crypto";

export const OVERLEAF_BASE_URL = "https://www.overleaf.com";

export interface ConnectionRow {
  user_id: string;
  base_url: string;
  overleaf_user_id: string;
  email: string | null;
  cookie_ciphertext: string;
  csrf_ciphertext: string;
  status: string;
  needs_reauth_reason: string | null;
  saved_at: string;
  updated_at: string;
}

export interface ConnectionStatus {
  state: "connected" | "needs_reauth" | "none";
  baseUrl?: string;
  overleafUserId?: string;
  email?: string;
  savedAt?: string;
  updatedAt?: string;
  reason?: string;
}

export async function getConnectionRow(
  db: D1Database,
  userId: string,
): Promise<ConnectionRow | null> {
  return await db
    .prepare(
      `SELECT user_id, base_url, overleaf_user_id, email, cookie_ciphertext, csrf_ciphertext,
              status, needs_reauth_reason, saved_at, updated_at
         FROM overleaf_connections WHERE user_id = ?`,
    )
    .bind(userId)
    .first<ConnectionRow>();
}

/** Lightweight status for the console and ping; never decrypts the cookie. */
export async function getConnectionStatus(
  db: D1Database,
  userId: string,
): Promise<ConnectionStatus> {
  const row = await db
    .prepare(
      `SELECT base_url, overleaf_user_id, email, status, needs_reauth_reason, saved_at, updated_at
         FROM overleaf_connections WHERE user_id = ?`,
    )
    .bind(userId)
    .first<{
      base_url: string;
      overleaf_user_id: string;
      email: string | null;
      status: string;
      needs_reauth_reason: string | null;
      saved_at: string;
      updated_at: string;
    }>();
  if (!row) return { state: "none" };
  return {
    state: row.status === "connected" ? "connected" : "needs_reauth",
    baseUrl: row.base_url,
    overleafUserId: row.overleaf_user_id,
    ...(row.email ? { email: row.email } : {}),
    savedAt: row.saved_at,
    updatedAt: row.updated_at,
    ...(row.needs_reauth_reason && row.status !== "connected"
      ? { reason: row.needs_reauth_reason }
      : {}),
  };
}

/** Decrypt the stored credential for the DO. Throws auth errors for reauth/none. */
export async function loadIdentityForUser(
  env: Env,
  userId: string,
): Promise<Identity | null> {
  const row = await getConnectionRow(env.DB, userId);
  if (!row) return null;
  if (row.status !== "connected") {
    throw new OverleafAuthError(
      "Your stored Overleaf session needs to be reconnected in the console.",
    );
  }
  const cookie = await decryptCredential(
    env.OVERLEAF_CREDENTIAL_KEY,
    row.cookie_ciphertext,
    cookieAad(userId),
  );
  const csrf = await decryptCredential(
    env.OVERLEAF_CREDENTIAL_KEY,
    row.csrf_ciphertext,
    csrfAad(userId),
  );
  return {
    baseUrl: row.base_url,
    cookie,
    csrf,
    userId: row.overleaf_user_id,
    userEmail: row.email ?? "",
  };
}

/** Persist a rotated cookie captured from Set-Cookie on an Overleaf response. */
export async function persistRotatedCookie(
  env: Env,
  userId: string,
  cookie: string,
): Promise<void> {
  const ciphertext = await encryptCredential(
    env.OVERLEAF_CREDENTIAL_KEY,
    cookie,
    cookieAad(userId),
  );
  await env.DB.prepare(
    `UPDATE overleaf_connections
        SET cookie_ciphertext = ?, updated_at = ?
      WHERE user_id = ? AND status = 'connected'`,
  )
    .bind(ciphertext, new Date().toISOString(), userId)
    .run();
}

export async function markNeedsReauth(
  db: D1Database,
  userId: string,
  reason: string,
): Promise<void> {
  const safeReason = reason.slice(0, 500);
  await db
    .prepare(
      `UPDATE overleaf_connections
          SET status = 'needs_reauth', needs_reauth_reason = ?, updated_at = ?
        WHERE user_id = ?`,
    )
    .bind(safeReason, new Date().toISOString(), userId)
    .run();
}

export async function connectionSummaryForUser(
  db: D1Database,
  userId: string,
): Promise<ConnectionSummary> {
  const status = await getConnectionStatus(db, userId);
  if (status.state === "none") return { state: "none" };
  if (status.state === "needs_reauth") {
    return { state: "needs_reauth", base_url: status.baseUrl };
  }
  return {
    state: "connected",
    ...(status.email ? { email: status.email } : {}),
    ...(status.overleafUserId ? { overleaf_user_id: status.overleafUserId } : {}),
    ...(status.baseUrl ? { base_url: status.baseUrl } : {}),
    ...(status.savedAt ? { saved_at: status.savedAt } : {}),
  };
}

export interface ValidatedOverleaf {
  identity: Identity;
  cookieCiphertext: string;
  csrfCiphertext: string;
}

/**
 * Accept the common ways a user copies an Overleaf session:
 * - the full Cookie request header value (`overleaf_session2=...; overleaf.sid=...`)
 * - a line copied with the `Cookie:` prefix
 * - only the `overleaf_session2` cookie value (`s%3A...`)
 */
export function normalizeCookieInput(raw: string): string {
  let value = raw.trim();
  if (/^cookie\s*:/i.test(value)) {
    value = value.replace(/^cookie\s*:/i, "").trim();
  }
  if (value && (value.startsWith("s%3A") || value.startsWith("s:") || !value.includes("="))) {
    value = `overleaf_session2=${value}`;
  }
  return value;
}

/**
 * Validate a raw Cookie header against Overleaf and encrypt it for storage.
 * Used by the authenticated console and consent-page cookie forms.
 */
export async function validateAndEncryptCookie(
  env: Env,
  userId: string,
  rawCookie: string,
): Promise<ValidatedOverleaf> {
  const cookie = typeof rawCookie === "string" ? normalizeCookieInput(rawCookie) : "";
  if (cookie.length === 0 || cookie.length > 16_384) {
    throw new Error("Cookie value is empty or too large.");
  }
  if (/[\r\n]/.test(cookie)) {
    throw new Error("Cookie value contains invalid characters.");
  }
  const identity = await validateCookie(cookie, { baseUrl: OVERLEAF_BASE_URL });
  const cookieCiphertext = await encryptCredential(
    env.OVERLEAF_CREDENTIAL_KEY,
    identity.cookie,
    cookieAad(userId),
  );
  const csrfCiphertext = await encryptCredential(
    env.OVERLEAF_CREDENTIAL_KEY,
    identity.csrf,
    csrfAad(userId),
  );
  return { identity, cookieCiphertext, csrfCiphertext };
}

/** Upsert an already-validated, encrypted connection. */
export async function saveEncryptedConnection(
  db: D1Database,
  userId: string,
  input: {
    baseUrl: string;
    overleafUserId: string;
    email: string | null;
    cookieCiphertext: string;
    csrfCiphertext: string;
  },
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO overleaf_connections
         (user_id, base_url, overleaf_user_id, email, cookie_ciphertext, csrf_ciphertext,
          status, needs_reauth_reason, saved_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'connected', NULL, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         base_url = excluded.base_url,
         overleaf_user_id = excluded.overleaf_user_id,
         email = excluded.email,
         cookie_ciphertext = excluded.cookie_ciphertext,
         csrf_ciphertext = excluded.csrf_ciphertext,
         status = 'connected',
         needs_reauth_reason = NULL,
         saved_at = excluded.saved_at,
         updated_at = excluded.updated_at`,
    )
    .bind(
      userId,
      input.baseUrl,
      input.overleafUserId,
      input.email,
      input.cookieCiphertext,
      input.csrfCiphertext,
      now,
      now,
    )
    .run();
}

export async function deleteConnection(db: D1Database, userId: string): Promise<boolean> {
  const result = await db
    .prepare("DELETE FROM overleaf_connections WHERE user_id = ?")
    .bind(userId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

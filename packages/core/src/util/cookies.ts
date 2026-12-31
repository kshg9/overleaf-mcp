export function parseSetCookieHeaders(headers: Headers): string[] {
  const withGetSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof withGetSetCookie.getSetCookie === "function") {
    return withGetSetCookie.getSetCookie();
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

function firstCookiePair(raw: string): string {
  return raw.split(";")[0]?.trim() ?? "";
}

function cookieName(pair: string): string {
  const first = firstCookiePair(pair);
  const eq = first.indexOf("=");
  return eq > 0 ? first.slice(0, eq) : "";
}

// Transient load-balancer cookies must never be persisted in the stored
// Overleaf session jar; they are only merged into the socket upgrade header
// (and overwritten there so a stale GCLB from the stored cookie cannot pin the
// WS upgrade to the wrong backend).
const TRANSIENT_COOKIE = /^(gclb|awsalb|awsalbcors|__cf_bm)$/i;

/**
 * Merge cookies from a response into an existing Cookie header. Adds names not
 * already present and overwrites transient load-balancer cookies (such as
 * `GCLB`) so the WebSocket upgrade lands on the same backend as the handshake.
 */
export function mergeSetCookies(existing: string, responseHeaders: Headers): string {
  const raw = parseSetCookieHeaders(responseHeaders);
  if (!raw.length) return existing;
  const entries: Array<{ lower: string; pair: string }> = [];
  const indexByLower = new Map<string, number>();
  for (const part of existing.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const name = cookieName(trimmed);
    const lower = name.toLowerCase();
    if (lower && !indexByLower.has(lower)) {
      indexByLower.set(lower, entries.length);
    }
    entries.push({ lower, pair: trimmed });
  }
  let changed = false;
  for (const sc of raw) {
    const first = firstCookiePair(sc);
    const name = cookieName(first);
    if (!name) continue;
    const lower = name.toLowerCase();
    const existingIdx = indexByLower.get(lower);
    if (existingIdx !== undefined) {
      if (TRANSIENT_COOKIE.test(name) && entries[existingIdx]!.pair !== first) {
        entries[existingIdx] = { lower, pair: first };
        changed = true;
      }
      continue;
    }
    indexByLower.set(lower, entries.length);
    entries.push({ lower, pair: first });
    changed = true;
  }
  if (!changed) return existing;
  return entries.map((e) => e.pair).join("; ");
}

/**
 * Update cookie values that already exist in the stored session jar using
 * Set-Cookie headers from an Overleaf response. Returns the new Cookie header
 * when something changed, or null when unchanged.
 */
export function updateCookieJar(jar: string, headers: Headers): string | null {
  const updates = parseSetCookieHeaders(headers);
  if (!updates.length) return null;
  const order: string[] = [];
  const values = new Map<string, string>();
  for (const part of jar.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const name = trimmed.slice(0, eq);
    if (!values.has(name)) order.push(name);
    values.set(name, trimmed.slice(eq + 1));
  }
  let changed = false;
  for (const sc of updates) {
    const first = firstCookiePair(sc);
    const eq = first.indexOf("=");
    if (eq <= 0) continue;
    const name = first.slice(0, eq);
    const value = first.slice(eq + 1);
    if (TRANSIENT_COOKIE.test(name)) continue;
    // Only rotate cookies we already track (plus Overleaf's own session
    // cookies). Never let an arbitrary response add tracking cookies.
    if (!values.has(name) && !/^overleaf/i.test(name)) continue;
    if (value === "" || /;\s*max-age=0\b/i.test(sc)) {
      if (values.delete(name)) changed = true;
      continue;
    }
    if (values.get(name) !== value) {
      if (!values.has(name)) order.push(name);
      values.set(name, value);
      changed = true;
    }
  }
  if (!changed) return null;
  return order
    .filter((name) => values.has(name))
    .map((name) => `${name}=${values.get(name)}`)
    .join("; ");
}

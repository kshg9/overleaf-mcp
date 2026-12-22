export function parseSetCookieHeaders(headers: Headers): string[] {
  const withGetSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof withGetSetCookie.getSetCookie === "function") {
    return withGetSetCookie.getSetCookie();
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

function cookieName(pair: string): string {
  const first = pair.split(";")[0]?.trim() ?? "";
  const eq = first.indexOf("=");
  return eq > 0 ? first.slice(0, eq) : "";
}

/**
 * Merge cookies from a response into an existing Cookie header by ADDING names
 * that are not already present. Used for the WebSocket upgrade: the Overleaf
 * SaaS load balancer sets a `GCLB` cookie on the handshake response and the WS
 * upgrade must hit the same backend (in-memory sid), so we carry it along.
 */
export function mergeSetCookies(existing: string, responseHeaders: Headers): string {
  const raw = parseSetCookieHeaders(responseHeaders);
  const existingNames = new Set(
    existing
      .split(";")
      .map((p) => p.split("=")[0]?.trim().toLowerCase() ?? "")
      .filter(Boolean),
  );
  const adds: string[] = [];
  for (const sc of raw) {
    const first = sc.split(";")[0]?.trim() ?? "";
    const name = cookieName(first);
    if (!name || existingNames.has(name.toLowerCase())) continue;
    adds.push(first);
    existingNames.add(name.toLowerCase());
  }
  if (!adds.length) return existing;
  return existing ? `${existing}; ${adds.join("; ")}` : adds.join("; ");
}

// Transient load-balancer cookies must never be persisted in the stored
// Overleaf session jar; they are only merged into the socket upgrade header.
const TRANSIENT_COOKIE = /^(gclb|awsalb|awsalbcors|__cf_bm)$/i;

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
    const first = sc.split(";")[0]?.trim() ?? "";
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

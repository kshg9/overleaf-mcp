import { OverleafAuthError, OverleafUnavailableError } from "../api/errors.js";
import type { FetchLike } from "../util/fetch.js";

export const DEFAULT_OVERLEAF_BASE_URL = "https://www.overleaf.com";

export interface Identity {
  baseUrl: string;
  cookie: string;
  csrf: string;
  userId: string;
  userEmail: string;
}

export interface ValidateCookieOptions {
  baseUrl?: string;
  fetch?: FetchLike;
}

function extractMeta(html: string, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const nameFirst = new RegExp(`<meta\\s+name=["']${escaped}["']\\s+content=["']([^"']*)["']`, "i");
  const direct = html.match(nameFirst)?.[1];
  if (direct !== undefined) return direct;
  const contentFirst = new RegExp(`<meta\\s+content=["']([^"']*)["']\\s+name=["']${escaped}["']`, "i");
  return html.match(contentFirst)?.[1];
}

/**
 * Validate a raw Overleaf Cookie header against GET /project and extract the
 * identity fields (ol-user_id, ol-usersEmail, ol-csrfToken). Used both at
 * Connect Overleaf time and on every fresh session load.
 */
export async function validateCookie(
  cookie: string,
  options: ValidateCookieOptions = {},
): Promise<Identity> {
  const baseUrl = (options.baseUrl ?? DEFAULT_OVERLEAF_BASE_URL).replace(/\/+$/, "");
  const fetchFn: FetchLike = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  let res: Response;
  try {
    res = await fetchFn(`${baseUrl}/project`, {
      method: "GET",
      redirect: "manual",
      headers: { Cookie: cookie },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new OverleafUnavailableError(`Could not reach Overleaf: ${msg}`);
  }
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get("location") ?? "";
    throw new OverleafAuthError(
      `Session cookie rejected (redirected to ${location || "login"}). ` +
        "The cookie is likely expired — reconnect Overleaf in the console.",
    );
  }
  if (res.status === 401 || res.status === 403) {
    throw new OverleafAuthError(`Session cookie rejected (HTTP ${res.status}). Reconnect Overleaf in the console.`);
  }
  if (!res.ok) {
    throw new OverleafAuthError(`GET /project returned HTTP ${res.status}`);
  }
  const html = await res.text();
  const userId = extractMeta(html, "ol-user_id");
  const userEmail = extractMeta(html, "ol-usersEmail") ?? "";
  const csrf = extractMeta(html, "ol-csrfToken");
  if (!userId) {
    throw new OverleafAuthError(
      "Could not find ol-user_id meta tag on /project page. " +
        "The cookie may be invalid or this is an unsupported Overleaf version.",
    );
  }
  if (!csrf) {
    throw new OverleafAuthError(
      "Could not find ol-csrfToken meta tag on /project page. " +
        "The cookie may be invalid or this is an unsupported Overleaf version.",
    );
  }
  return { baseUrl, cookie, csrf, userId, userEmail };
}

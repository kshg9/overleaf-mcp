import type { SessionContext } from "../session/context.js";
import { OverleafApiError, OverleafAuthError } from "./errors.js";

function joinUrl(base: string, path: string): string {
  return `${base}/${path.replace(/^\/+/, "")}`;
}

export function classifyAuthBad(res: Response): OverleafAuthError | null {
  if (res.status === 401 || res.status === 403) {
    return new OverleafAuthError(`HTTP ${res.status} on ${res.url || "request"}`);
  }
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location") ?? "";
    if (/\/login(\?|$|\/)/i.test(loc)) {
      return new OverleafAuthError(`redirected to ${loc} — session expired`);
    }
  }
  return null;
}

async function checkAuth(ctx: SessionContext, res: Response): Promise<Response> {
  await ctx.captureSetCookie(res.headers);
  const authErr = classifyAuthBad(res);
  if (authErr) return ctx.authFailed(authErr);
  return res;
}

export async function olGet(
  ctx: SessionContext,
  path: string,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  const id = await ctx.getIdentity();
  const res = await ctx.fetch(joinUrl(id.baseUrl, path), {
    method: "GET",
    redirect: "manual",
    headers: { Cookie: id.cookie, ...extraHeaders },
  });
  return checkAuth(ctx, res);
}

export interface PostOptions {
  // Newer Overleaf routes validate the body with z.strictObject and reject the
  // legacy `_csrf` body field; the header alone is enough for them (it is all
  // the web client sends). Default true keeps the existing routes unchanged.
  csrfInBody?: boolean;
}

export async function olPostJson(
  ctx: SessionContext,
  path: string,
  body: Record<string, unknown> = {},
  extraHeaders: Record<string, string> = {},
  options: PostOptions = {},
): Promise<Response> {
  const id = await ctx.getIdentity();
  const res = await ctx.fetch(joinUrl(id.baseUrl, path), {
    method: "POST",
    redirect: "manual",
    headers: {
      Cookie: id.cookie,
      "Content-Type": "application/json",
      "X-Csrf-Token": id.csrf,
      ...extraHeaders,
    },
    body: JSON.stringify(options.csrfInBody === false ? body : { _csrf: id.csrf, ...body }),
  });
  return checkAuth(ctx, res);
}

// multipart/form-data POST (file uploads). fetch sets the boundary header.
export async function olPostForm(ctx: SessionContext, path: string, form: FormData): Promise<Response> {
  const id = await ctx.getIdentity();
  const res = await ctx.fetch(joinUrl(id.baseUrl, path), {
    method: "POST",
    redirect: "manual",
    headers: { Cookie: id.cookie, "X-Csrf-Token": id.csrf },
    body: form,
  });
  return checkAuth(ctx, res);
}

export async function olDelete(
  ctx: SessionContext,
  path: string,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  const id = await ctx.getIdentity();
  const res = await ctx.fetch(joinUrl(id.baseUrl, path), {
    method: "DELETE",
    redirect: "manual",
    headers: {
      Cookie: id.cookie,
      "X-Csrf-Token": id.csrf,
      ...extraHeaders,
    },
  });
  return checkAuth(ctx, res);
}

export async function expectOk(res: Response, hint?: string): Promise<Response> {
  if (res.ok) return res;
  // Defensive: primitives above already throw on auth-bad responses, but a
  // caller that constructed its own fetch (or bypassed the auth check) still
  // benefits from the same classification here.
  const authErr = classifyAuthBad(res);
  if (authErr) throw authErr;
  const body = await res.text().catch(() => "");
  throw new OverleafApiError(res.status, body, hint);
}

export async function asJson<T = unknown>(res: Response, hint?: string): Promise<T> {
  await expectOk(res, hint);
  return (await res.json()) as T;
}

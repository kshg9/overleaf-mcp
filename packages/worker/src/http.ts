// Shared request parsing and JSON error responses for API handlers.

import { hasValidOrigin } from "./cookies";
import { jsonResponse } from "./responses";

export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function jsonError(error: string, message: string, status: number): Response {
  return jsonResponse({ error, message }, status);
}

export function invalidOriginError(): Response {
  return jsonError("invalid_origin", "The request origin did not match.", 403);
}

export function requireValidOrigin(request: Request): Response | null {
  return hasValidOrigin(request) ? null : invalidOriginError();
}

export function unauthorizedError(): Response {
  return jsonError("unauthorized", "Sign in required.", 401);
}

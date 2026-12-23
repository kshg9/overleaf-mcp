// Small same-origin JSON client for the Worker API.

export interface User {
  login: string;
  email: string | null;
  isAdmin?: boolean;
}

export interface AdminInvite {
  id: string;
  label: string;
  token: string | null;
  maxUses: number | null;
  uses: number;
  status: "active" | "redeemed" | "expired";
  createdAt: string;
  expiresAt: string | null;
  usedAt: string | null;
}

export interface AdminUser {
  id: string;
  login: string;
  email: string | null;
  createdAt: string;
}

export interface AdminInvitesData {
  user: User & { id: string };
  origin: string;
  inviteOnly: boolean;
  maxUsers: number | null;
  invites: AdminInvite[];
  users: AdminUser[];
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

export interface SessionInfo {
  user: User | null;
  githubConfigured: boolean;
  mcpResource: string;
}

export interface ConsoleInfo {
  user: User;
  connection: ConnectionStatus;
  mcpResource: string;
}

export interface ConsentDetails {
  clientName: string;
  clientDomain: string | null;
  redirectHost: string;
  redirectIsLoopback: boolean;
  scope: string[];
}

export interface AuthorizeInfo {
  details: ConsentDetails;
  handle: string;
  csrf: string;
  user: User | null;
  connection: ConnectionStatus | null;
  githubConfigured: boolean;
  authorizePath: string;
  mcpResource: string;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  redirectTo?: string;

  constructor(message: string, status: number, code?: string, redirectTo?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.redirectTo = redirectTo;
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // Non-JSON error response.
  }
  if (!response.ok) {
    const message =
      typeof data.message === "string"
        ? data.message
        : `Request failed (HTTP ${response.status}).`;
    throw new ApiError(
      message,
      response.status,
      typeof data.error === "string" ? data.error : undefined,
      typeof data.redirectTo === "string" ? data.redirectTo : undefined,
    );
  }
  return data as T;
}

export async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  });
  return await parseResponse<T>(response);
}

export async function apiPost<T>(path: string, body: unknown = {}): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  return await parseResponse<T>(response);
}

export function formatWhen(iso: string | undefined): string {
  if (!iso) return "unknown";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

export function safeLocalNext(next: string | null, fallback: string): string {
  if (!next || next.length > 2000) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  if (/[\u0000-\u001f]/.test(next)) return fallback;
  return next;
}

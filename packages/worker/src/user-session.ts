// One Durable Object per user id. It owns the user's SessionContext (Overleaf
// socket, active project, doc cache, serialization lock) and executes core
// tools against it. Session-level failures are returned as tagged values so
// the Worker can map them to explicit MCP errors.

import { DurableObject } from "cloudflare:workers";
import {
  OverleafAuthError,
  OverleafNotConnectedError,
  OverleafUnavailableError,
  SessionContext,
  executeTool,
  type ToolResponse,
} from "@overleaf-mcp/core";
import {
  connectionSummaryForUser,
  loadIdentityForUser,
  markNeedsReauth,
  persistRotatedCookie,
} from "./credentials";

export type ToolCallErrorCode =
  | "NO_OVERLEAF_CONNECTION"
  | "OVERLEAF_REAUTH_REQUIRED"
  | "OVERLEAF_UNAVAILABLE"
  | "TOOL_FAILED";

export type ToolCallOutcome =
  | { ok: true; result: ToolResponse }
  | { ok: false; code: ToolCallErrorCode; message: string };

// Drop the Overleaf WebSocket and stop heartbeats after 5 minutes without a
// tool call so idle per-user Durable Objects can hibernate instead of staying
// awake indefinitely. The next tool call reconnects transparently.
const SOCKET_IDLE_TIMEOUT_MS = 5 * 60 * 1000;

export class UserSession extends DurableObject<Env> {
  private context: SessionContext | null = null;
  private contextUserId: string | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private contextFor(userId: string): SessionContext {
    if (this.context && this.contextUserId === userId) return this.context;
    if (this.context) this.context.reset();
    const env = this.env;
    this.contextUserId = userId;
    this.context = new SessionContext({
      loadIdentity: () => loadIdentityForUser(env, userId),
      persistCookie: (cookie) => persistRotatedCookie(env, userId, cookie),
      markNeedsReauth: (reason) => markNeedsReauth(env.DB, userId, reason),
      connectionSummary: () => connectionSummaryForUser(env.DB, userId),
      idleTimeoutMs: SOCKET_IDLE_TIMEOUT_MS,
    });
    return this.context;
  }

  /**
   * Run one tool for the owning user. Unknown tools and validation errors come
   * back as normal tool responses; only session-level problems use the tagged
   * error shape.
   */
  async callTool(userId: string, name: string, args: unknown): Promise<ToolCallOutcome> {
    const ctx = this.contextFor(userId);
    try {
      const result = await executeTool(ctx, name, args);
      return { ok: true, result };
    } catch (error) {
      if (error instanceof OverleafAuthError) {
        // authFailed() already persisted needs_reauth; drop in-memory state so
        // the next call after the user reconnects starts from a clean session.
        ctx.reset();
        return { ok: false, code: "OVERLEAF_REAUTH_REQUIRED", message: error.message };
      }
      if (error instanceof OverleafNotConnectedError) {
        return { ok: false, code: "NO_OVERLEAF_CONNECTION", message: error.message };
      }
      if (error instanceof OverleafUnavailableError) {
        return { ok: false, code: "OVERLEAF_UNAVAILABLE", message: error.message };
      }
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, code: "TOOL_FAILED", message };
    }
  }

  /** Drop cached identity, socket, project and doc state after a reconnect/disconnect. */
  async credentialChanged(_userId: string): Promise<void> {
    if (this.context) this.context.reset();
  }
}

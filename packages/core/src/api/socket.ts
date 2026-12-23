//
// Minimal Socket.IO 0.9 client tailored for Overleaf.
//
// Overleaf's bundled `socket.io-client@0.9.17-overleaf-N` fork accepts an
// `extraHeaders` option but never forwards it to either transport, so it is
// unusable from a server-side caller. We speak the wire protocol ourselves.
//
// Protocol reference: https://github.com/learnboost/socket.io-spec (v0.9.x)
// Frame format: `<type>:<id>:<endpoint>:<data>`
//   0 disconnect | 1 connect | 2 heartbeat | 3 message | 4 json
//   5 event { name, args } | 6 ack `:::<id>+<json>` | 7 error

import {
  OverleafApiError,
  OverleafAuthError,
  OverleafUnavailableError,
  isSessionLevelError,
} from "./errors.js";
import type { Identity } from "../session/identity.js";
import type { ProjectEntity } from "./projectTypes.js";
import type { FetchLike } from "../util/fetch.js";
import { mergeSetCookies } from "../util/cookies.js";
import { latin1ToUtf8 } from "../util/base64.js";
import { logger as defaultLogger, type Logger } from "../util/logger.js";

export interface OtUpdate {
  doc: string;
  // `i`/`d` are text inserts/deletes; `c` + `t` anchor a review-panel comment
  // thread `t` on the existing text `c` at position `p` (no text change).
  op?: Array<{ p: number; i?: string; d?: string; u?: boolean; c?: string; t?: string }>;
  v: number;
  lastV?: number;
  hash?: string;
  // Only `tc` may be client-supplied. The real-time service sets
  // `meta.source` / `meta.user_id` / `meta.tsRT` itself and its zod schema
  // rejects the update outright if we send them ("Unrecognized keys").
  meta?: { tc: string };
}

export interface JoinDocResult {
  docLines: string[];
  version: number;
  updates: unknown[];
  ranges: unknown;
}

type EventListener = (args: unknown[]) => void;

interface PendingAck {
  resolve: (data: unknown[]) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Minimal WebSocket surface used by the client (implemented by Workers WebSocket). */
export interface RawSocket {
  accept?(): void;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  readonly readyState: number;
  addEventListener(type: string, listener: (event: { data?: unknown; code?: number; reason?: string }) => void): void;
}

const WS_OPEN = 1;

export interface SocketConfig {
  fetch: FetchLike;
  log?: Logger;
}

export class OverleafSocket {
  private ws: RawSocket | null = null;
  private nextAckId = 1;
  private pending = new Map<number, PendingAck>();
  private pendingConnectReject: ((err: Error) => void) | null = null;
  private listeners = new Map<string, EventListener[]>();
  private heartbeatInterval = 60_000;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  private readonly log: Logger;
  joinedProject: ProjectEntity | null = null;
  publicId: string | null = null;
  permissionsLevel: string | null = null;
  protocolVersion: number | null = null;

  constructor(
    public readonly projectId: string,
    public readonly identity: Identity,
    private readonly cfg: SocketConfig,
  ) {
    this.log = cfg.log ?? defaultLogger;
  }

  async connect(timeoutMs = 15_000): Promise<void> {
    const base = this.identity.baseUrl.replace(/\/+$/, "");
    const origin = new URL(base).origin;
    const hsUrl = `${base}/socket.io/1/?projectId=${encodeURIComponent(this.projectId)}&t=${Date.now()}`;
    const hsRes = await this.cfg.fetch(hsUrl, {
      method: "GET",
      redirect: "manual",
      headers: {
        Cookie: this.identity.cookie,
        Origin: origin,
      },
    });
    if (hsRes.status >= 300 && hsRes.status < 400) {
      const loc = hsRes.headers.get("location") ?? "";
      if (/\/login(\?|$|\/)/i.test(loc)) {
        throw new OverleafAuthError(`Socket.IO handshake redirected to ${loc} — session expired`);
      }
      throw new OverleafAuthError(`Socket.IO handshake returned ${hsRes.status} -> ${loc}`);
    }
    if (hsRes.status === 401 || hsRes.status === 403) {
      const body = await hsRes.text().catch(() => "");
      throw new OverleafAuthError(`Socket.IO handshake returned ${hsRes.status}: ${body.slice(0, 200)}`);
    }
    if (hsRes.status === 429 || hsRes.status >= 500) {
      const body = await hsRes.text().catch(() => "");
      throw new OverleafUnavailableError(
        `Socket.IO handshake returned HTTP ${hsRes.status}${body ? `: ${body.slice(0, 200)}` : ""}`,
      );
    }
    if (hsRes.status !== 200) {
      const body = await hsRes.text().catch(() => "");
      throw new OverleafApiError(hsRes.status, body, "Socket.IO handshake failed");
    }
    const hsBody = await hsRes.text();
    const [sid, hbStr, , transports] = hsBody.split(":");
    if (!sid || !transports?.includes("websocket")) {
      throw new OverleafApiError(0, hsBody, "handshake response did not include a sid or websocket transport");
    }
    this.heartbeatInterval = Math.max(15_000, (Number(hbStr) || 60) * 1000 - 5_000);
    // The Overleaf SaaS sits behind a GCP load balancer that pins requests to
    // a backend via a `GCLB` cookie set on the handshake response. The WS
    // upgrade MUST land on the same backend (it carries the in-memory sid),
    // so extract any Set-Cookie from the handshake and merge it into the
    // Cookie header we send on the upgrade.
    // Workers fetch() requires http(s):// with an Upgrade: websocket header
    // (raw ws(s):// schemes are rejected by the Fetch API).
    const upgradeCookie = mergeSetCookies(this.identity.cookie, hsRes.headers);
    const wsUrl = `${base}/socket.io/1/websocket/${sid}`;
    let upgradeRes: Response;
    try {
      upgradeRes = await this.cfg.fetch(wsUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          Upgrade: "websocket",
          Cookie: upgradeCookie,
          Origin: origin,
        },
      });
    } catch (err) {
      if (isSessionLevelError(err)) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      throw new OverleafApiError(0, "", `WebSocket upgrade request failed: ${msg}`);
    }
    if (upgradeRes.status >= 300 && upgradeRes.status < 400) {
      throw new OverleafAuthError(`WebSocket upgrade redirected (HTTP ${upgradeRes.status}) — session expired`);
    }
    if (upgradeRes.status === 401 || upgradeRes.status === 403) {
      const body = await upgradeRes.text().catch(() => "");
      throw new OverleafAuthError(
        `WebSocket upgrade rejected (HTTP ${upgradeRes.status})${body ? `: ${body.slice(0, 200)}` : ""}`,
      );
    }
    const raw = (upgradeRes as unknown as { webSocket?: RawSocket }).webSocket;
    if (!raw) {
      const body = await upgradeRes.text().catch(() => "");
      const detail = body ? `HTTP ${upgradeRes.status}: ${body.slice(0, 200)}` : `HTTP ${upgradeRes.status}`;
      throw new OverleafApiError(upgradeRes.status, detail, "WebSocket upgrade failed: response had no webSocket");
    }
    raw.accept?.();
    this.ws = raw;
    this.closed = false;

    raw.addEventListener("message", (event) => {
      const data = event.data;
      if (typeof data === "string") this.handleFrame(data);
      else if (data instanceof ArrayBuffer) this.handleFrame(new TextDecoder().decode(data));
    });
    raw.addEventListener("close", (event) => {
      this.handleClosed(event.code, event.reason);
    });
    raw.addEventListener("error", () => {
      this.handleClosed(1006, "socket error");
    });

    this.startHeartbeats();

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
      const cleanup = () => {
        clearTimeout(settleTimer);
        if (fallbackTimer) clearTimeout(fallbackTimer);
        this.off("joinProjectResponse", once);
        this.pendingConnectReject = null;
      };
      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) reject(err);
        else resolve();
      };
      this.pendingConnectReject = (err) => finish(err);
      const settleTimer = setTimeout(
        () => finish(new OverleafApiError(0, "", `WebSocket upgrade did not complete within ${timeoutMs}ms`)),
        timeoutMs,
      );
      const once: EventListener = (args) => {
        const payload = args[0] as
          | {
              publicId?: string;
              project?: ProjectEntity;
              permissionsLevel?: string;
              protocolVersion?: number;
            }
          | undefined;
        if (payload) {
          this.joinedProject = payload.project ?? null;
          this.publicId = payload.publicId ?? null;
          this.permissionsLevel = payload.permissionsLevel ?? null;
          this.protocolVersion = payload.protocolVersion ?? null;
        }
        finish();
      };
      this.on("joinProjectResponse", once);
      // Some servers (older / v1 path) won't emit joinProjectResponse on the
      // initial WS connect; fall back to emitting joinProject explicitly.
      fallbackTimer = setTimeout(() => {
        if (this.joinedProject || settled || !this.isOpen()) return;
        this.log.info("no joinProjectResponse received, falling back to explicit joinProject emit");
        this.emit<[ProjectEntity, string, number] | ProjectEntity>("joinProject", [{ project_id: this.projectId }])
          .then((ret) => {
            const tuple = Array.isArray(ret) ? ret : [ret];
            const [project, perm, proto] = tuple as [ProjectEntity, string, number];
            this.joinedProject = project ?? null;
            this.permissionsLevel = perm ?? null;
            this.protocolVersion = typeof proto === "number" ? proto : null;
            finish();
          })
          .catch((err: unknown) => finish(err instanceof Error ? err : new Error(String(err))));
      }, 3_000);
    });
  }

  private handleClosed(code?: number, reason?: string): void {
    this.stopHeartbeats();
    this.closed = true;
    const r = reason ?? "";
    this.log.warn(`socket closed code=${code ?? "?"} reason=${r}`);
    const err = new Error(`socket closed (${code ?? "?"}) ${r}`);
    this.pendingConnectReject?.(err);
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
  }

  private startHeartbeats(): void {
    this.heartbeatTimer = setInterval(() => {
      if (this.isOpen()) {
        try {
          this.ws?.send("2::");
        } catch {
          /* ignore */
        }
      }
    }, this.heartbeatInterval);
  }

  private stopHeartbeats(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  private handleFrame(frame: string): void {
    if (!frame) return;
    // Parse `<type>:<id>:<endpoint>:<data>`. Data may contain colons, so split
    // only on the first three.
    const m = frame.match(/^(\d+):([^:]*):([^:]*):?([\s\S]*)$/);
    if (!m) {
      this.log.debug("ignoring unparseable frame", frame.slice(0, 120));
      return;
    }
    const type = m[1];
    const data = m[4];
    switch (type) {
      case "0": // disconnect
        this.log.warn("server sent disconnect frame");
        this.closed = true;
        this.pendingConnectReject?.(new Error("server sent disconnect frame"));
        try {
          this.ws?.close();
        } catch {
          /* ignore */
        }
        return;
      case "1": // connect ack — usually with empty endpoint
        return;
      case "2": // heartbeat from server, echo back
        try {
          this.ws?.send("2::");
        } catch {
          /* ignore */
        }
        return;
      case "5": {
        // Event: `5:<id>[+]::{"name":"event","args":[...]}`
        let obj: { name?: string; args?: unknown[] } = {};
        try {
          obj = JSON.parse(data);
        } catch {
          return;
        }
        const name = obj.name;
        if (!name) return;
        const args = obj.args ?? [];
        const ls = this.listeners.get(name);
        if (ls) {
          for (const l of [...ls]) {
            try {
              l(args);
            } catch (e) {
              this.log.error(`listener for ${name} threw`, e);
            }
          }
        }
        return;
      }
      case "6": {
        // ACK: `6:::<id>[+<data_json>]`. The ack id is at the start of `data`.
        const plus = data.indexOf("+");
        const ackIdStr = plus >= 0 ? data.slice(0, plus) : data;
        const ackDataRaw = plus >= 0 ? data.slice(plus + 1) : "";
        const ackId = Number(ackIdStr);
        const pending = this.pending.get(ackId);
        if (!pending) return;
        this.pending.delete(ackId);
        clearTimeout(pending.timer);
        let arr: unknown[] = [];
        if (ackDataRaw) {
          try {
            arr = JSON.parse(ackDataRaw);
          } catch {
            arr = [ackDataRaw];
          }
          if (!Array.isArray(arr)) arr = [arr];
        }
        // Overleaf's ack convention: first element is the error (null on
        // success); remaining elements are the result.
        const err = arr[0];
        if (err) {
          pending.reject(err instanceof Error ? err : new Error(typeof err === "string" ? err : JSON.stringify(err)));
        } else {
          pending.resolve(arr.slice(1));
        }
        return;
      }
      case "7": {
        // Type-7 frames mean the server invalidated our session (cookie
        // expired server-side, etc). Reject all pending acks with an
        // OverleafAuthError so the reconnect/reauth wrapper picks them up.
        this.log.error("server error frame, treating as auth-recoverable", data);
        const authErr = new OverleafAuthError(`server error frame: ${data}`);
        this.pendingConnectReject?.(authErr);
        for (const [, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(authErr);
        }
        this.pending.clear();
        this.closed = true;
        try {
          this.ws?.close();
        } catch {
          /* ignore */
        }
        return;
      }
      default:
        return;
    }
  }

  on(event: string, listener: EventListener): void {
    const arr = this.listeners.get(event) ?? [];
    arr.push(listener);
    this.listeners.set(event, arr);
  }

  once(event: string, listener: EventListener): void {
    const wrap: EventListener = (args) => {
      this.off(event, wrap);
      listener(args);
    };
    this.on(event, wrap);
  }

  off(event: string, listener: EventListener): void {
    const arr = this.listeners.get(event);
    if (!arr) return;
    const i = arr.indexOf(listener);
    if (i >= 0) arr.splice(i, 1);
  }

  async emit<T = unknown>(name: string, args: unknown[] = [], timeoutMs = 15_000): Promise<T> {
    if (!this.ws || !this.isOpen()) {
      throw new OverleafApiError(0, "", "socket not open");
    }
    const ackId = this.nextAckId++;
    const frame = `5:${ackId}+::${JSON.stringify({ name, args })}`;
    return await new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(ackId);
        reject(new Error(`event '${name}' timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(ackId, {
        resolve: (data) => resolve((data.length <= 1 ? data[0] : data) as T),
        reject,
        timer,
      });
      try {
        this.ws!.send(frame);
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(ackId);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  isOpen(): boolean {
    return !this.closed && this.ws?.readyState === WS_OPEN;
  }

  disconnect(): void {
    this.stopHeartbeats();
    this.closed = true;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        /* ignore */
      }
      this.ws = null;
    }
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error("socket closed by client"));
    }
    this.pending.clear();
  }
}

/** Decode Overleaf's latin1-packed doc lines into UTF-8 text. */
export function decodeJoinedDocLines(lines: string[] | undefined): string[] {
  return (lines ?? []).map((line) => latin1ToUtf8(line));
}

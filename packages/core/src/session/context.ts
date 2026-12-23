import { OverleafApiError, OverleafAuthError, OverleafNotConnectedError, OverleafUnavailableError, isSessionLevelError } from "../api/errors.js";
import {
  decodeJoinedDocLines,
  OverleafSocket,
  type JoinDocResult,
  type OtUpdate,
} from "../api/socket.js";
import {
  flattenTree,
  isTrackChangesOnForUser,
  type FlatEntity,
  type ProjectEntity,
} from "../api/projectTypes.js";
import type { CompileResponse } from "../api/compileTypes.js";
import {
  addEntity,
  applyTrackChangesState,
  docPathById,
  findByPathIn,
  relocateEntity,
  removeEntity,
  ProjectSelector,
  setLastCompile,
  type ActiveProject,
  type ProjectSession,
} from "./activeProject.js";
import type { Identity } from "./identity.js";
import { updateCookieJar } from "../util/cookies.js";
import type { FetchLike } from "../util/fetch.js";
import { SerialQueue } from "../util/lock.js";
import { logger as defaultLogger, type Logger } from "../util/logger.js";

export interface CachedDoc {
  docId: string;
  text: string;
  version: number;
}

export interface ConnectionSummary {
  state: "connected" | "needs_reauth" | "none";
  email?: string;
  overleaf_user_id?: string;
  base_url?: string;
  saved_at?: string;
}

export interface SessionHooks {
  /** Load and decrypt the stored Overleaf credential; null if none is stored. */
  loadIdentity(): Promise<Identity | null>;
  /** Persist a rotated Overleaf Cookie header (encrypted by the implementation). */
  persistCookie(cookie: string): Promise<void>;
  /** Record that the stored Overleaf session is no longer valid. */
  markNeedsReauth(reason: string): Promise<void>;
  /** Lightweight (no decryption) connection info for ping/status. */
  connectionSummary(): Promise<ConnectionSummary>;
  /**
   * Disconnect the Overleaf WebSocket and clear cached project/doc state after
   * this many milliseconds of inactivity. 0 (default) disables auto-disconnect.
   * Set in the Durable Object so idle sessions stop heartbeating and can sleep.
   */
  idleTimeoutMs?: number;
  /** Injectable fetch for tests. */
  fetch?: FetchLike;
  log?: Logger;
}

interface SocketState {
  socket: OverleafSocket;
  publicId?: string;
  joinedProject?: ProjectEntity;
}

interface TreeNode {
  _id: string;
  name: string;
  docs?: TreeNode[];
  fileRefs?: TreeNode[];
  folders?: TreeNode[];
}

export class SessionContext implements ProjectSession {
  identity: Identity | null = null;
  private loadingIdentity: Promise<Identity> | null = null;
  private socket: OverleafSocket | null = null;
  private docs = new Map<string, CachedDoc>();
  active: ActiveProject | null = null;
  selector = new ProjectSelector(this);
  private hiddenLock: SerialQueue = new SerialQueue();
  private watchedSockets = new WeakSet<object>();
  private reauthMarked = false;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private activeCalls = 0;

  constructor(readonly hooks: SessionHooks) {}

  private get idleTimeoutMs(): number {
    return this.hooks.idleTimeoutMs ?? 0;
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleDisconnect(): void {
    this.clearIdleTimer();
    if (this.idleTimeoutMs <= 0 || this.activeCalls > 0 || !this.socket) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.activeCalls > 0 || !this.socket) return;
      this.log.info(`closing idle Overleaf session after ${this.idleTimeoutMs}ms`);
      this.closeProject();
    }, this.idleTimeoutMs);
  }

  /** Pause idle auto-disconnect while a tool call is running. */
  beginActivity(): void {
    this.activeCalls++;
    this.clearIdleTimer();
  }

  /** Resume the idle countdown once a tool call finishes. */
  endActivity(): void {
    this.activeCalls = Math.max(0, this.activeCalls - 1);
    this.scheduleIdleDisconnect();
  }

  get log(): Logger {
    return this.hooks.log ?? defaultLogger;
  }

  // ---- identity and auth failure handling ----

  async getIdentity(): Promise<Identity> {
    if (this.identity) return this.identity;
    if (this.loadingIdentity) return this.loadingIdentity;
    const loading = this.hooks
      .loadIdentity()
      .then((id) => {
        if (!id) throw new OverleafNotConnectedError();
        this.identity = id;
        this.reauthMarked = false;
        return id;
      })
      .finally(() => {
        this.loadingIdentity = null;
      });
    this.loadingIdentity = loading;
    return loading;
  }

  private clearIdentityAndSocket(): void {
    this.identity = null;
    this.loadingIdentity = null;
    this.disconnectSocket();
    this.docs.clear();
  }

  /**
   * Central auth-failure path: mark the stored connection as needing reauth and
   * clear the in-memory session. Workers never launch a browser to
   * recover; the user reconnects through the console.
   */
  async authFailed(err: OverleafAuthError): Promise<never> {
    this.clearIdentityAndSocket();
    if (!this.reauthMarked) {
      this.reauthMarked = true;
      try {
        await this.hooks.markNeedsReauth(err.message);
      } catch (e) {
        this.log.error("failed to persist needs_reauth", e instanceof Error ? e.message : e);
      }
    }
    throw err;
  }

  /** Clear every piece of per-session state (used after reconnect/disconnect). */
  reset(): void {
    this.clearIdentityAndSocket();
    this.active = null;
    this.selector = new ProjectSelector(this);
    this.watchedSockets = new WeakSet();
    this.reauthMarked = false;
  }

  async connectionSummary(): Promise<ConnectionSummary> {
    return this.hooks.connectionSummary();
  }

  async fetch(input: string, init?: RequestInit): Promise<Response> {
    const fetchFn: FetchLike = this.hooks.fetch ?? ((i, opts) => globalThis.fetch(i, opts));
    try {
      return await fetchFn(input, init);
    } catch (err) {
      if (isSessionLevelError(err)) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      throw new OverleafUnavailableError(`Could not reach Overleaf: ${msg}`);
    }
  }

  /** Persist rotated session cookies captured from Overleaf Set-Cookie headers. */
  async captureSetCookie(headers: Headers): Promise<void> {
    if (!this.identity) return;
    const updated = updateCookieJar(this.identity.cookie, headers);
    if (!updated) return;
    this.identity = { ...this.identity, cookie: updated };
    try {
      await this.hooks.persistCookie(updated);
    } catch (err) {
      this.log.warn("failed to persist rotated Overleaf cookie", err instanceof Error ? err.message : err);
    }
  }

  // ---- serialization ----

  withLock<T>(fn: () => Promise<T>): Promise<T> {
    return this.hiddenLock.run(fn);
  }

  // ---- doc cache ----

  async ensureDocLoaded(docId: string): Promise<CachedDoc> {
    const cached = this.docs.get(docId);
    if (cached) return cached;
    const r = await this.joinDoc(docId);
    const entry: CachedDoc = { docId, text: r.docLines.join("\n"), version: r.version };
    this.docs.set(docId, entry);
    return entry;
  }

  updateDoc(docId: string, newText: string, newVersion: number): void {
    this.docs.set(docId, { docId, text: newText, version: newVersion });
  }

  dropDoc(docId: string): void {
    this.docs.delete(docId);
  }

  clearDocCache(): void {
    this.docs.clear();
  }

  getCachedDoc(docId: string): CachedDoc | undefined {
    return this.docs.get(docId);
  }

  // ---- active project ----

  getActiveProject(): ActiveProject | null {
    return this.active;
  }

  findByPath(path: string): FlatEntity | undefined {
    return findByPathIn(this.active, path);
  }

  docPathById(): Map<string, string> {
    return this.active ? docPathById(this.active) : new Map();
  }

  setLastCompile(result: CompileResponse): void {
    if (this.active) setLastCompile(this.active, result);
  }

  /** ProjectSession implementation: called by ProjectSelector. */
  open(projectId: string, opts: { fresh?: boolean } = {}): Promise<ActiveProject> {
    return this.openProject(projectId, opts);
  }

  async openProject(projectId: string, opts: { fresh?: boolean } = {}): Promise<ActiveProject> {
    // ensureSocketForProject reuses an open socket together with the project
    // snapshot from its original join; a fresh open must drop it and rejoin.
    if (opts.fresh) this.disconnectSocket();
    const { joinedProject } = await this.ensureSocketForProject(projectId);
    if (!joinedProject) {
      throw new Error("joinProject did not return a project entity");
    }
    this.docs.clear();
    // rootFolder is an array containing the single top-level folder.
    const root = joinedProject.rootFolder?.[0];
    const entities = root ? flattenTree(root) : [];
    const identity = await this.getIdentity();
    const trackChangesOnForMe = isTrackChangesOnForUser(joinedProject, identity.userId);
    const rootDocId = joinedProject.rootDoc_id;
    const rootDocPath = rootDocId
      ? entities.find((e) => e.kind === "doc" && e.id === rootDocId)?.path
      : undefined;
    this.watchProjectEvents(projectId, identity.userId);
    this.active = {
      projectId,
      name: joinedProject.name ?? "(unnamed)",
      project: joinedProject,
      entities,
      trackChangesOnForMe,
      rootDocId,
      rootDocPath,
    };
    return this.active;
  }

  closeProject(): void {
    this.disconnectSocket();
    this.docs.clear();
    this.active = null;
  }

  // Collaborators change the project in the browser at any time. The real-time
  // service broadcasts track-changes toggles and every structural change to the
  // file tree; apply them to our copy so path lookups never resolve to a doc that
  // was renamed, moved or deleted (and replaced) since we joined.
  private watchProjectEvents(projectId: string, userId: string): void {
    const socket = this.socket;
    if (!socket || this.watchedSockets.has(socket)) return;
    this.watchedSockets.add(socket);
    const current = () => (this.active?.projectId === projectId ? this.active : null);
    socket.on("toggle-track-changes", (args) => {
      const ap = current();
      if (ap) applyTrackChangesState(ap, args[0], userId);
    });
    socket.on("reciveNewDoc", (args) => {
      const ap = current();
      const doc = args[1] as TreeNode | undefined;
      if (ap && doc?._id) addEntity(ap, "doc", doc._id, doc.name, String(args[0]));
    });
    socket.on("reciveNewFile", (args) => {
      const ap = current();
      const file = args[1] as TreeNode | undefined;
      if (ap && file?._id) addEntity(ap, "file", file._id, file.name, String(args[0]));
    });
    socket.on("reciveNewFolder", (args) => {
      const ap = current();
      const folder = args[1] as TreeNode | undefined;
      if (ap && folder?._id) addFolderTree(ap, folder, String(args[0]));
    });
    socket.on("reciveEntityRename", (args) => {
      const ap = current();
      if (ap && typeof args[0] === "string" && typeof args[1] === "string") {
        relocateEntity(ap, args[0], { name: args[1] });
      }
    });
    socket.on("reciveEntityMove", (args) => {
      const ap = current();
      if (ap && typeof args[0] === "string" && typeof args[1] === "string") {
        relocateEntity(ap, args[0], { parentFolderId: args[1] });
      }
    });
    socket.on("removeEntity", (args) => {
      const ap = current();
      if (ap && typeof args[0] === "string") {
        for (const docId of removeEntity(ap, args[0])) this.docs.delete(docId);
      }
    });
  }

  private onSocketRejoined(projectId: string, joinedProject: ProjectEntity | undefined): void {
    const ap = this.active;
    if (!ap || ap.projectId !== projectId || !joinedProject) return;
    const root = joinedProject.rootFolder?.[0];
    ap.project = joinedProject;
    ap.entities = root ? flattenTree(root) : [];
    ap.rootDocId = joinedProject.rootDoc_id;
    ap.rootDocPath = ap.entities.find((e) => e.kind === "doc" && e.id === ap.rootDocId)?.path;
    if (this.identity) {
      ap.trackChangesOnForMe = isTrackChangesOnForUser(joinedProject, this.identity.userId);
      this.watchProjectEvents(projectId, this.identity.userId);
    }
  }

  // ---- socket lifecycle ----

  disconnectSocket(): void {
    this.clearIdleTimer();
    if (this.socket) {
      try {
        this.socket.disconnect();
      } catch {
        /* ignore */
      }
      this.socket = null;
    }
  }

  async ensureSocketForProject(projectId: string): Promise<SocketState> {
    if (this.socket && this.socket.projectId === projectId && this.socket.isOpen()) {
      return {
        socket: this.socket,
        publicId: this.socket.publicId ?? undefined,
        joinedProject: this.socket.joinedProject ?? undefined,
      };
    }
    if (this.socket) {
      this.log.info(`switching project: ${this.socket.projectId} -> ${projectId}`);
      this.disconnectSocket();
    }
    const identity = await this.getIdentity();
    const s = new OverleafSocket(projectId, identity, {
      fetch: (url, init) => this.fetch(url, init),
      log: this.log,
    });
    try {
      await s.connect();
    } catch (err) {
      s.disconnect();
      if (err instanceof OverleafAuthError) return this.authFailed(err);
      throw err;
    }
    this.socket = s;
    this.scheduleIdleDisconnect();
    return {
      socket: s,
      publicId: s.publicId ?? undefined,
      joinedProject: s.joinedProject ?? undefined,
    };
  }

  // Snapshot the active project, run an emit, and if it fails because the
  // socket got torn down (auth-shaped error or "socket closed"), re-establish
  // the socket on the same project, and retry the emit exactly once. Auth
  // errors are never retried: the stored credential needs the user to
  // reconnect, so we mark needs_reauth and surface OVERLEAF_REAUTH_REQUIRED.
  private async withReconnectingSocket<T>(
    op: () => Promise<T>,
    prep?: () => Promise<void>,
  ): Promise<T> {
    const projectId = this.socket?.projectId ?? this.active?.projectId;
    try {
      return await op();
    } catch (err) {
      if (err instanceof OverleafAuthError) return this.authFailed(err);
      if (
        err instanceof OverleafNotConnectedError ||
        err instanceof OverleafUnavailableError
      ) {
        throw err;
      }
      const isClosed = err instanceof Error && /socket closed|socket not open/i.test(err.message);
      if (!isClosed || !projectId) throw err;
      this.log.info(`socket op failed (${(err as Error).message}); reconnecting to project ${projectId}`);
      this.disconnectSocket();
      // The fresh socket won't have any docs joined, so any cached doc text +
      // version is referring to the old session — clear it so the next caller
      // (or the prep step below) re-fetches from the server.
      this.docs.clear();
      let rejoined: SocketState;
      try {
        rejoined = await this.ensureSocketForProject(projectId);
      } catch (e) {
        if (e instanceof OverleafAuthError) return this.authFailed(e);
        throw e;
      }
      this.onSocketRejoined(projectId, rejoined.joinedProject);
      if (prep) await prep();
      try {
        return await op();
      } catch (err2) {
        if (err2 instanceof OverleafAuthError) return this.authFailed(err2);
        if (err2 instanceof Error && /socket closed|socket not open/i.test(err2.message)) {
          this.disconnectSocket();
        }
        throw err2;
      }
    }
  }

  async joinDoc(docId: string): Promise<JoinDocResult> {
    return this.withReconnectingSocket(async () => {
      if (!this.socket) {
        if (this.active) throw new OverleafApiError(0, "", "socket not open");
        throw new OverleafApiError(0, "", "no active project — call open_project first");
      }
      // The ack returns `[docLinesAscii, version, updates, ranges]`.
      const ret = await this.socket.emit<[string[], number, unknown[], unknown] | unknown>("joinDoc", [
        docId,
        { encodeRanges: true },
      ]);
      const tuple = Array.isArray(ret) ? ret : [ret];
      const [docLinesAscii, version, updates, ranges] = tuple as [string[], number, unknown[], unknown];
      const docLines = decodeJoinedDocLines(docLinesAscii);
      return { docLines, version: version ?? 0, updates: updates ?? [], ranges };
    });
  }

  async leaveDoc(docId: string): Promise<void> {
    // Best-effort; if the socket is gone, the doc is already implicitly left.
    if (!this.socket) return;
    await this.socket.emit("leaveDoc", [docId]).catch(() => undefined);
  }

  async applyOtUpdate(docId: string, update: OtUpdate): Promise<void> {
    await this.withReconnectingSocket(
      async () => {
        if (!this.socket) {
          if (this.active) throw new OverleafApiError(0, "", "socket not open");
          throw new OverleafApiError(0, "", "no active project — call open_project first");
        }
        await this.socket.emit("applyOtUpdate", [docId, update]);
      },
      // After a reconnect, the fresh socket has no docs joined. Re-join so the
      // retried applyOtUpdate hits a socket that knows about this doc. Note:
      // joinDoc returns the current version, but our `update.v` was computed
      // against the pre-reconnect version. The server's OT layer either accepts
      // (if the version matches) or rejects with a version-conflict, which we
      // propagate to the caller — same as if the original emit had failed.
      async () => {
        await this.joinDoc(docId);
      },
    );
  }
}

function addFolderTree(ap: ActiveProject, folder: TreeNode, parentFolderId: string): void {
  addEntity(ap, "folder", folder._id, folder.name, parentFolderId);
  for (const d of folder.docs ?? []) addEntity(ap, "doc", d._id, d.name, folder._id);
  for (const f of folder.fileRefs ?? []) addEntity(ap, "file", f._id, f.name, folder._id);
  for (const sub of folder.folders ?? []) addFolderTree(ap, sub, folder._id);
}

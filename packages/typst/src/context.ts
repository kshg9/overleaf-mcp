// Per-user Typst session state: decrypted cookie identity, HTTP/GraphQL
// calls, Yjs file reads/edits, and per-file mutation serialization.

import { bytesToBase64 } from "./base64.js";
import { generateClientId } from "./client-id.js";
import type { Edit } from "./edit-diff.js";
import { editYjsText, decodeYjsText, replaceYjsText, type EditYjsResult } from "./yjs.js";
import {
  TypstApiError,
  TypstAuthError,
  TypstNotConnectedError,
  TypstUnavailableError,
  isTypstSessionLevelError,
} from "./errors.js";
import {
  CREATE_PROJECT_MUTATION,
  DASHBOARD_CONTENT_QUERY,
  DELETE_FILES_MUTATION,
  DELETE_PROJECT_MUTATION,
  PROJECT_FILES_QUERY,
  UPDATE_FILES_MUTATION,
} from "./graphql.js";
import { DEFAULT_TYPST_API_BASE_URL, typstApiHeaders, type TypstFetch } from "./identity.js";
import {
  hashText,
  readTextContent,
  utf8ByteLength,
  type ReadTextOptions,
  type ReadTextResult,
} from "./read-content.js";
import {
  matchGlob,
  replaceBatchInContent,
  resolveReplacementRules,
  searchInContent,
  type GrepMatch,
  type ReplacementOutput,
  type ReplacementRequest,
  type ReplacementRule,
} from "./search.js";
import {
  normalizeFile,
  normalizeProject,
  normalizeProjectDetail,
  type RawTypstFileMeta,
  type RawTypstProject,
  type RawTypstProjectDetail,
  type TypstConnectionSummary,
  type TypstFileMeta,
  type TypstIdentity,
  type TypstProjectDetail,
  type TypstProjectSummary,
  type TypstSessionUser,
} from "./types.js";
import {
  countCompileDiagnostics,
  normalizeCompileDiagnostics,
  normalizeCompileMetadata,
  type TypstCompileFile,
  type TypstCompileOutcome,
  type TypstCompilerBackend,
  type TypstRenderPagesOutcome,
} from "./compile.js";

export interface TypstLogger {
  debug(msg: string, extra?: unknown): void;
  info(msg: string, extra?: unknown): void;
  warn(msg: string, extra?: unknown): void;
  error(msg: string, extra?: unknown): void;
}

const defaultLogger: TypstLogger = {
  debug: (msg, extra) => console.debug(`[typst-mcp debug] ${msg}`, extra ?? ""),
  info: (msg, extra) => console.info(`[typst-mcp info] ${msg}`, extra ?? ""),
  warn: (msg, extra) => console.warn(`[typst-mcp warn] ${msg}`, extra ?? ""),
  error: (msg, extra) => console.error(`[typst-mcp error] ${msg}`, extra ?? ""),
};

export interface TypstHooks {
  /** Load and decrypt the stored typst.app cookie; null if none is stored. */
  loadIdentity(): Promise<TypstIdentity | null>;
  /** Record that the stored typst.app session is no longer valid. */
  markNeedsReauth(reason: string): Promise<void>;
  /** Lightweight (no decryption) connection info for typst_status. */
  connectionSummary(): Promise<TypstConnectionSummary>;
  /** Injectable fetch for tests. */
  fetch?: TypstFetch;
  log?: TypstLogger;
  clientId?: string;
  apiBaseUrl?: string;
  /** Compiler engine for typst_compile / typst_render_pages (WASM in the Worker). */
  compiler?: TypstCompilerBackend;
}

class KeyedQueue {
  private tails = new Map<string, Promise<void>>();

  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => gate);
    this.tails.set(key, tail);
    await previous.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}

function isAuthResponse(res: Response): boolean {
  if (res.status === 401 || res.status === 403) return true;
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get("location") ?? "";
    return /signin|login|auth/i.test(location);
  }
  return false;
}

const textEncoder = new TextEncoder();

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function normalizeProjectPath(path: string): string {
  return path.replace(/^\/+/, "");
}

function findProjectFile(
  files: TypstFileMeta[],
  filePathOrId: string,
): TypstFileMeta | undefined {
  const normalized = normalizeProjectPath(filePathOrId);
  return (
    files.find((file) => file.id === filePathOrId) ??
    files.find((file) => file.name === normalized || file.name === filePathOrId)
  );
}

function normalizeCreatedFile(raw: RawTypstFileMeta | RawTypstFileMeta[]): TypstFileMeta {
  return normalizeFile(Array.isArray(raw) ? raw[0]! : raw);
}

function validateExpectedHash(expectedHash: string | undefined): void {
  if (expectedHash !== undefined && !/^[a-f\d]{64}$/i.test(expectedHash)) {
    throw new Error(
      "expected_hash must be the 64-character SHA-256 content_hash returned by typst_read_file.",
    );
  }
}

function detectMimeType(fileName: string): string | undefined {
  switch (fileName.toLowerCase().split(".").pop()) {
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "svg":
      return "image/svg+xml";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "bmp":
      return "image/bmp";
    case "pdf":
      return "application/pdf";
    default:
      return undefined;
  }
}

async function readApiError(res: Response): Promise<{ codes: string[]; message: string; body: string }> {
  const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
  let codes: string[] = [];
  let message = "";
  let body = "";
  try {
    if (contentType.includes("application/json")) {
      const json = (await res.json()) as { code?: unknown; message?: unknown };
      if (Array.isArray(json.code)) {
        codes = json.code.filter((code): code is string => typeof code === "string");
      }
      if (typeof json.message === "string") message = json.message;
      body = JSON.stringify(json);
    } else {
      body = await res.text();
      message = body.slice(0, 200);
    }
  } catch {
    // Leave defaults.
  }
  if (codes.length === 0) {
    const defaults: Record<number, string> = {
      404: "FILE_NOT_FOUND",
      413: "FILE_TOO_LARGE",
      429: "RATE_LIMIT_EXCEEDED",
      503: "TEMPORARILY_UNAVAILABLE",
    };
    const fallback = defaults[res.status];
    if (fallback) codes = [fallback];
  }
  return { codes, message: message || `HTTP ${res.status}`, body };
}

function apiError(status: number, codes: string[], message: string, body = ""): TypstApiError {
  const label = codes.length > 0 ? ` (${codes.join(", ")})` : "";
  return new TypstApiError(
    status,
    codes,
    `Typst API error ${status}${label}: ${message.slice(0, 200)}`,
    body,
  );
}

export interface RestCallOptions {
  queryParams?: Record<string, string>;
  headers?: Record<string, string>;
  body?: BodyInit | null;
  preflight?: boolean;
}

export interface TypstReadResult {
  file: TypstFileMeta;
  encoding: "utf-8" | "base64";
  content?: string;
  contentHash?: string;
  totalLines?: number;
  startLine?: number;
  endLine?: number;
  truncated?: boolean;
  nextOffset?: number;
  truncatedBy?: "lines" | "bytes";
  base64?: string;
  byteCount?: number;
  mimeType?: string;
  isImage?: boolean;
}

export interface WriteFileResult {
  file: TypstFileMeta;
  created: boolean;
  bytesWritten: number;
}

export interface EditFileOptions {
  expectedHash?: string;
  matchMode?: "exact" | "fuzzy";
  dryRun?: boolean;
}

export interface EditFileResult {
  file: TypstFileMeta;
  appliedCount: number;
  previousLength: number;
  updatedLength: number;
  diff: string;
  patch: string;
  firstChangedLine?: number;
  contentHash: string;
  dryRun: boolean;
  usedFuzzyMatch: boolean;
}

export interface GrepProjectOptions {
  pattern: string;
  path?: string;
  glob?: string;
  literal?: boolean;
  ignoreCase?: boolean;
  context?: number;
  limit?: number;
}

export interface GrepProjectResult {
  matches: GrepMatch[];
  totalMatches: number;
  filesSearched: number;
  truncated: boolean;
}

export interface FindAndReplaceOptions extends ReplacementRequest {
  filePath?: string;
  glob?: string;
  dryRun?: boolean;
}

export interface FindAndReplaceResult {
  filesModified: Array<{
    file: TypstFileMeta;
    replacementsCount: number;
    replacementCounts: number[];
    firstChangedLine?: number;
    diff?: string;
    patch?: string;
  }>;
  totalReplacements: number;
  dryRun: boolean;
}

export class TypstContext {
  identity: TypstIdentity | null = null;
  private loadingIdentity: Promise<TypstIdentity> | null = null;
  private reauthMarked = false;
  private readonly fileLocks = new KeyedQueue();
  private readonly projectLock = new KeyedQueue();
  private readonly clientId: string;

  constructor(readonly hooks: TypstHooks) {
    this.clientId = hooks.clientId ?? generateClientId(8);
  }

  private get log(): TypstLogger {
    return this.hooks.log ?? defaultLogger;
  }

  // ---- identity and auth failure handling ----

  async getIdentity(): Promise<TypstIdentity> {
    if (this.identity) return this.identity;
    if (this.loadingIdentity) return this.loadingIdentity;
    const loading = this.hooks
      .loadIdentity()
      .then((identity) => {
        if (!identity) throw new TypstNotConnectedError();
        this.identity = identity;
        this.reauthMarked = false;
        return identity;
      })
      .finally(() => {
        this.loadingIdentity = null;
      });
    this.loadingIdentity = loading;
    return loading;
  }

  async authFailed(err: TypstAuthError): Promise<never> {
    this.identity = null;
    this.loadingIdentity = null;
    if (!this.reauthMarked) {
      this.reauthMarked = true;
      try {
        await this.hooks.markNeedsReauth(err.message);
      } catch (error) {
        this.log.error(
          "failed to persist typst needs_reauth",
          error instanceof Error ? error.message : error,
        );
      }
    }
    throw err;
  }

  reset(): void {
    this.identity = null;
    this.loadingIdentity = null;
    this.reauthMarked = false;
  }

  async connectionSummary(): Promise<TypstConnectionSummary> {
    return this.hooks.connectionSummary();
  }

  // ---- serialization ----

  withFileLock<T>(projectId: string, fileId: string, fn: () => Promise<T>): Promise<T> {
    return this.fileLocks.run(`${projectId}:${fileId}`, fn);
  }

  withProjectLock<T>(fn: () => Promise<T>): Promise<T> {
    return this.projectLock.run("project", fn);
  }

  // ---- HTTP ----

  private async fetchRaw(input: string, init?: RequestInit): Promise<Response> {
    const fetchFn: TypstFetch = this.hooks.fetch ?? ((url, opts) => globalThis.fetch(url, opts));
    try {
      return await fetchFn(input, init);
    } catch (err) {
      if (isTypstSessionLevelError(err)) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      throw new TypstUnavailableError(`Could not reach typst.app: ${msg}`);
    }
  }

  private apiBase(identity: TypstIdentity): string {
    return (this.hooks.apiBaseUrl ?? identity.baseUrl ?? DEFAULT_TYPST_API_BASE_URL).replace(/\/+$/, "");
  }

  async restCall(
    method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH",
    path: string,
    options: RestCallOptions = {},
  ): Promise<{ response: Response; contentType: string; etag: string | null }> {
    const identity = await this.getIdentity();
    const url = new URL(`/v1/${path.replace(/^\/+/, "")}`, this.apiBase(identity));
    if (options.queryParams) {
      for (const [key, value] of Object.entries(options.queryParams)) {
        url.searchParams.set(key, value);
      }
    }
    const headers: Record<string, string> = {
      ...typstApiHeaders(identity.cookie, this.clientId),
      ...options.headers,
    };
    if (options.preflight === false) delete headers["X-Typst-Preflight"];
    const res = await this.fetchRaw(url.toString(), {
      method,
      headers,
      body: options.body ?? undefined,
      redirect: "manual",
    });
    if (isAuthResponse(res)) {
      return await this.authFailed(
        new TypstAuthError(
          `typst.app rejected the stored session (HTTP ${res.status}). Reconnect Typst in the console.`,
        ),
      );
    }
    if (!res.ok) {
      const error = await readApiError(res);
      throw apiError(res.status, error.codes, error.message, error.body);
    }
    const contentType = (res.headers.get("content-type") ?? "application/octet-stream")
      .split(";")[0]!
      .toLowerCase();
    return { response: res, contentType, etag: res.headers.get("etag") };
  }

  async graphql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
    const identity = await this.getIdentity();
    const res = await this.fetchRaw(`${this.apiBase(identity)}/v1/graphql`, {
      method: "POST",
      redirect: "manual",
      headers: {
        ...typstApiHeaders(identity.cookie, this.clientId),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, variables: variables ?? {} }),
    });
    if (isAuthResponse(res)) {
      return await this.authFailed(
        new TypstAuthError(
          `typst.app rejected the stored session (HTTP ${res.status}). Reconnect Typst in the console.`,
        ),
      );
    }
    if (!res.ok) {
      const error = await readApiError(res);
      throw apiError(res.status, error.codes, `GraphQL ${error.message}`, error.body);
    }
    let payload: { data?: T; errors?: Array<{ message?: string }> };
    try {
      payload = (await res.json()) as typeof payload;
    } catch {
      throw apiError(res.status, ["INVALID_JSON"], "typst.app returned invalid JSON");
    }
    if (payload.errors && payload.errors.length > 0) {
      const message = payload.errors
        .map((error) => error.message ?? "unknown GraphQL error")
        .join("; ");
      if (/unauth|forbidden|not signed in|session|expired/i.test(message)) {
        return await this.authFailed(
          new TypstAuthError(`typst.app rejected the stored session: ${message}`),
        );
      }
      throw apiError(res.status, ["GRAPHQL_ERROR"], message);
    }
    if (payload.data === undefined || payload.data === null) {
      throw apiError(res.status, ["EMPTY_GRAPHQL_DATA"], "typst.app returned empty GraphQL data");
    }
    return payload.data;
  }

  // ---- projects ----

  async listProjects(): Promise<{
    user: { id: string; name: string | null; email: string | null };
    projects: TypstProjectSummary[];
    externalProjects: TypstProjectSummary[];
  }> {
    interface DashboardData {
      user:
        | (TypstSessionUser & {
            projects?: RawTypstProject[] | null;
            externalProjects?: RawTypstProject[] | null;
          })
        | null;
    }
    const data = await this.graphql<DashboardData>(DASHBOARD_CONTENT_QUERY);
    if (!data.user) {
      return await this.authFailed(
        new TypstAuthError("The stored typst.app session is not signed in. Reconnect Typst in the console."),
      );
    }
    return {
      user: {
        id: data.user.id,
        name: data.user.name ?? null,
        email: data.user.email?.address ?? null,
      },
      projects: (data.user.projects ?? []).map(normalizeProject),
      externalProjects: (data.user.externalProjects ?? []).map(normalizeProject),
    };
  }

  async getProject(projectId: string): Promise<TypstProjectDetail> {
    const data = await this.graphql<{ project: RawTypstProjectDetail | null }>(
      PROJECT_FILES_QUERY,
      { projectId },
    );
    if (!data.project) {
      throw apiError(404, ["PROJECT_NOT_FOUND"], `Project ${projectId} not found in typst.app`);
    }
    return normalizeProjectDetail(data.project);
  }

  async createProject(options: {
    name: string;
    files?: Array<{ name: string; content: string }>;
    owner?: string;
    folder?: string;
    pinnedVersion?: string;
  }): Promise<TypstProjectSummary> {
    const files =
      options.files && options.files.length > 0
        ? options.files
        : [
            {
              name: "main.typ",
              content: `#set page(paper: "a4")\n#set text(size: 11pt)\n\n= ${options.name}\n`,
            },
          ];
    const data = await this.graphql<{ createProject: RawTypstProject }>(
      CREATE_PROJECT_MUTATION,
      {
        name: options.name,
        owner: options.owner ?? null,
        folder: options.folder ?? null,
        files,
        pinnedVersion: options.pinnedVersion ?? "0.15.1",
      },
    );
    return normalizeProject(data.createProject);
  }

  async deleteProject(projectId: string): Promise<boolean> {
    const data = await this.graphql<{ deleteProject: boolean }>(DELETE_PROJECT_MUTATION, {
      id: projectId,
    });
    return Boolean(data.deleteProject);
  }

  // ---- files ----

  async listFiles(projectId: string): Promise<TypstFileMeta[]> {
    return (await this.getProject(projectId)).files;
  }

  async resolveFile(projectId: string, filePathOrId: string): Promise<TypstFileMeta> {
    const files = await this.listFiles(projectId);
    const match = findProjectFile(files, filePathOrId);
    if (!match) {
      throw apiError(
        404,
        ["FILE_NOT_FOUND"],
        `File "${filePathOrId}" not found in project ${projectId}. Use typst_list_files to inspect paths.`,
      );
    }
    return match;
  }

  async downloadFileYjs(projectId: string, fileId: string): Promise<Uint8Array> {
    const { response } = await this.restCall("GET", `files/${projectId}/${fileId}/yjs`);
    return new Uint8Array(await response.arrayBuffer());
  }

  async downloadFileBlob(projectId: string, fileId: string): Promise<Uint8Array> {
    const { response } = await this.restCall("GET", `files/${projectId}/${fileId}`);
    return new Uint8Array(await response.arrayBuffer());
  }

  async readFile(
    projectId: string,
    filePathOrId: string,
    options: ReadTextOptions = {},
  ): Promise<TypstReadResult> {
    const file = await this.resolveFile(projectId, filePathOrId);
    if (file.is_multiplayable) {
      const yjsBytes = await this.downloadFileYjs(projectId, file.id);
      const text = decodeYjsText(yjsBytes);
      const page: ReadTextResult = await readTextContent(text, options);
      return {
        file,
        encoding: "utf-8",
        content: page.content,
        contentHash: page.contentHash,
        totalLines: page.totalLines,
        startLine: page.startLine,
        endLine: page.endLine,
        truncated: page.truncated,
        ...(page.nextOffset !== undefined ? { nextOffset: page.nextOffset } : {}),
        ...(page.truncatedBy !== undefined ? { truncatedBy: page.truncatedBy } : {}),
      };
    }
    const blob = await this.downloadFileBlob(projectId, file.id);
    const mimeType = detectMimeType(file.name);
    return {
      file,
      encoding: "base64",
      base64: bytesToBase64(blob),
      byteCount: blob.byteLength,
      ...(mimeType ? { mimeType } : {}),
      isImage: Boolean(mimeType?.startsWith("image/")),
    };
  }

  async saveYjsUpdate(projectId: string, fileId: string, encodedUpdate: Uint8Array): Promise<void> {
    await this.restCall("PUT", `files/${projectId}/${fileId}/yjs`, {
      body: toArrayBuffer(encodedUpdate),
    });
  }

  private staleContentError(): TypstApiError {
    return apiError(
      409,
      ["STALE_CONTENT"],
      "File changed since it was read. Read the affected file again and retry with its content_hash.",
    );
  }

  async writeFile(
    projectId: string,
    filePathOrId: string,
    content: string,
    options: { expectedHash?: string } = {},
  ): Promise<WriteFileResult> {
    const normalized = normalizeProjectPath(filePathOrId);
    if (!normalized) throw new Error("file_path must be a non-empty path.");
    validateExpectedHash(options.expectedHash);
    return await this.withFileLock(projectId, `path:${normalized}`, async () => {
      const files = await this.listFiles(projectId);
      const existing = findProjectFile(files, filePathOrId);
      if (existing) {
        return await this.withFileLock(projectId, existing.id, async () => {
          if (existing.is_multiplayable) {
            const remote = await this.downloadFileYjs(projectId, existing.id);
            if (options.expectedHash !== undefined) {
              const current = decodeYjsText(remote);
              const currentHash = await hashText(current);
              if (currentHash !== options.expectedHash.toLowerCase()) {
                throw this.staleContentError();
              }
            }
            const { encodedUpdate } = replaceYjsText(remote, content);
            await this.saveYjsUpdate(projectId, existing.id, encodedUpdate);
            return {
              file: existing,
              created: false,
              bytesWritten: utf8ByteLength(content),
            };
          }
          const raw = textEncoder.encode(content);
          const { response } = await this.restCall("PUT", `files/${projectId}/${existing.id}`, {
            body: toArrayBuffer(raw),
          });
          const updated = normalizeFile((await response.json()) as RawTypstFileMeta);
          return { file: updated, created: false, bytesWritten: raw.byteLength };
        });
      }
      const raw = textEncoder.encode(content);
      const { response } = await this.restCall("POST", `files/${projectId}`, {
        queryParams: { name: normalized, convert: "false" },
        body: toArrayBuffer(raw),
      });
      const created = normalizeCreatedFile(
        (await response.json()) as RawTypstFileMeta | RawTypstFileMeta[],
      );
      return { file: created, created: true, bytesWritten: raw.byteLength };
    });
  }

  async editFile(
    projectId: string,
    filePathOrId: string,
    edits: Edit[],
    options: EditFileOptions = {},
  ): Promise<EditFileResult> {
    validateExpectedHash(options.expectedHash);
    if (options.matchMode !== undefined && !["exact", "fuzzy"].includes(options.matchMode)) {
      throw new Error("match_mode must be exact or fuzzy.");
    }
    const file = await this.resolveFile(projectId, filePathOrId);
    if (!file.is_multiplayable) {
      throw apiError(
        400,
        ["NOT_MULTIPLAYABLE"],
        `File "${file.name}" is a binary blob and cannot be text-edited`,
      );
    }
    return await this.withFileLock(projectId, file.id, async () => {
      const remote = await this.downloadFileYjs(projectId, file.id);
      const currentText = decodeYjsText(remote);
      const currentHash = await hashText(currentText);
      if (
        options.expectedHash !== undefined &&
        currentHash !== options.expectedHash.toLowerCase()
      ) {
        throw this.staleContentError();
      }
      const result: EditYjsResult = editYjsText(
        remote,
        edits,
        file.name,
        options.matchMode ?? "exact",
      );
      if (!options.dryRun) {
        await this.saveYjsUpdate(projectId, file.id, result.encodedUpdate);
      }
      return {
        file,
        appliedCount: result.appliedCount,
        previousLength: result.previousText.length,
        updatedLength: result.updatedText.length,
        diff: result.diff,
        patch: result.patch,
        ...(result.firstChangedLine !== undefined
          ? { firstChangedLine: result.firstChangedLine }
          : {}),
        contentHash: options.dryRun ? currentHash : await hashText(result.updatedText),
        dryRun: Boolean(options.dryRun),
        usedFuzzyMatch: result.usedFuzzyMatch,
      };
    });
  }

  // ---- compile ----

  private async prepareCompile(
    projectId: string,
    requestedMainFile?: string,
  ): Promise<{ files: TypstCompileFile[]; main: string }> {
    const project = await this.getProject(projectId);
    const isTypSource = (file: TypstFileMeta) =>
      file.is_multiplayable && /\.typ$/i.test(file.name);

    let main: TypstFileMeta | undefined;
    if (requestedMainFile !== undefined) {
      main = findProjectFile(project.files, requestedMainFile);
      if (!main) {
        throw apiError(
          404,
          ["FILE_NOT_FOUND"],
          `Main file "${requestedMainFile}" not found in project ${projectId}. Use typst_list_files to inspect paths.`,
        );
      }
      if (!isTypSource(main)) {
        throw apiError(
          400,
          ["NOT_TYPST_SOURCE"],
          `Main file "${main.name}" is not an editable .typ text file.`,
        );
      }
    } else if (project.previewed) {
      const previewed = findProjectFile(project.files, project.previewed);
      if (previewed && isTypSource(previewed)) main = previewed;
    }
    if (!main) {
      main =
        project.files.find(
          (file) => normalizeProjectPath(file.name) === "main.typ" && isTypSource(file),
        ) ?? project.files.find(isTypSource);
    }
    if (!main) {
      throw apiError(
        400,
        ["NO_TYPST_MAIN_FILE"],
        `No .typ source file found in project ${projectId}. Pass main_file if the entry point has another name.`,
      );
    }

    const files: TypstCompileFile[] = [];
    for (const file of project.files) {
      const path = normalizeProjectPath(file.name);
      if (!path) continue;
      if (file.is_multiplayable) {
        const yjsBytes = await this.downloadFileYjs(projectId, file.id);
        files.push({ path, text: decodeYjsText(yjsBytes) });
      } else {
        const bytes = await this.downloadFileBlob(projectId, file.id);
        files.push({ path, bytes });
      }
    }
    return { files, main: normalizeProjectPath(main.name) };
  }

  async compileProject(
    projectId: string,
    options: { mainFile?: string } = {},
  ): Promise<TypstCompileOutcome> {
    const backend = this.hooks.compiler;
    if (!backend) throw new Error("Typst compile backend is not configured in this session.");
    const { files, main } = await this.prepareCompile(projectId, options.mainFile);
    const raw = await backend.compile({ files, main, format: "pdf" });
    const diagnostics = normalizeCompileDiagnostics(raw.diagnostics);
    const { errors, warnings } = countCompileDiagnostics(diagnostics);
    const metadata = normalizeCompileMetadata(raw.metadata);
    return {
      projectId,
      mainFile: main,
      success: errors === 0,
      errorCount: errors,
      warningCount: warnings,
      diagnostics,
      ...(metadata ? { metadata } : {}),
      filesLoaded: files.length,
    };
  }

  async renderProjectPages(
    projectId: string,
    options: {
      mainFile?: string;
      pages?: string;
      ppi?: number;
      maxPages?: number;
      maxPageBytes?: number;
    } = {},
  ): Promise<TypstRenderPagesOutcome> {
    const backend = this.hooks.compiler;
    if (!backend) throw new Error("Typst compile backend is not configured in this session.");
    const pagesSelector = options.pages ?? "1";
    const ppi = options.ppi ?? 144;
    const maxPages = options.maxPages ?? 8;
    const maxPageBytes = options.maxPageBytes ?? 5 * 1024 * 1024;
    const { files, main } = await this.prepareCompile(projectId, options.mainFile);
    const raw = await backend.compile({
      files,
      main,
      format: "png",
      pages: pagesSelector,
      ppi,
    });
    const diagnostics = normalizeCompileDiagnostics(raw.diagnostics);
    const { errors, warnings } = countCompileDiagnostics(diagnostics);
    const metadata = normalizeCompileMetadata(raw.metadata);
    const pages = raw.pages ?? [];
    if (errors === 0) {
      if (pages.length > maxPages) {
        throw new Error(
          `Requested page selection produced ${pages.length} pages, above the limit of ${maxPages}. ` +
            `Use a narrower pages selector such as "1" or "1-3".`,
        );
      }
      for (const page of pages) {
        if (page.bytes.byteLength > maxPageBytes) {
          throw new Error(
            `Rendered page ${page.page} is ${page.bytes.byteLength} bytes, above the per-page limit of ` +
              `${maxPageBytes} bytes. Use a lower ppi.`,
          );
        }
      }
    }
    return {
      projectId,
      mainFile: main,
      success: errors === 0,
      errorCount: errors,
      warningCount: warnings,
      diagnostics,
      ...(metadata ? { metadata } : {}),
      filesLoaded: files.length,
      ppi,
      pages:
        errors === 0
          ? pages.map((page) => ({
              page: page.page,
              bytes: page.bytes,
              byteCount: page.bytes.byteLength,
            }))
          : [],
    };
  }

  async uploadAsset(
    projectId: string,
    fileName: string,
    data: Uint8Array,
    options: { convert?: boolean } = {},
  ): Promise<{ file: TypstFileMeta; replaced: boolean; size: number }> {
    const normalized = normalizeProjectPath(fileName);
    if (!normalized) throw new Error("file_name must be a non-empty path.");
    return await this.withFileLock(projectId, `path:${normalized}`, async () => {
      const files = await this.listFiles(projectId);
      const existing = files.find((file) => file.name === normalized);
      if (existing && !existing.is_multiplayable && !options.convert) {
        const { response } = await this.restCall("PUT", `files/${projectId}/${existing.id}`, {
          body: toArrayBuffer(data),
        });
        const updated = normalizeFile((await response.json()) as RawTypstFileMeta);
        return { file: updated, replaced: true, size: data.byteLength };
      }
      const { response } = await this.restCall("POST", `files/${projectId}`, {
        queryParams: {
          name: normalized,
          convert: Boolean(options.convert).toString(),
        },
        body: toArrayBuffer(data),
      });
      const created = normalizeCreatedFile(
        (await response.json()) as RawTypstFileMeta | RawTypstFileMeta[],
      );
      return { file: created, replaced: false, size: data.byteLength };
    });
  }

  async renameFile(
    projectId: string,
    filePathOrId: string,
    newName: string,
  ): Promise<{ id: string; name: string }> {
    const file = await this.resolveFile(projectId, filePathOrId);
    const normalizedNewName = normalizeProjectPath(newName);
    if (!normalizedNewName) throw new Error("new_name must be a non-empty path.");
    const data = await this.graphql<{ updateFiles: Array<{ id: string; name: string }> }>(
      UPDATE_FILES_MUTATION,
      {
        projectId,
        updates: [{ id: file.id, fileName: normalizedNewName }],
      },
    );
    return data.updateFiles[0] ?? { id: file.id, name: normalizedNewName };
  }

  async deleteFile(
    projectId: string,
    filePathOrId: string,
  ): Promise<{ deletedId: string; name: string }> {
    const file = await this.resolveFile(projectId, filePathOrId);
    await this.graphql<{ deleteFiles: string[] }>(DELETE_FILES_MUTATION, {
      projectId,
      ids: [file.id],
    });
    return { deletedId: file.id, name: file.name };
  }

  // ---- search / replace ----

  async grepProject(projectId: string, options: GrepProjectOptions): Promise<GrepProjectResult> {
    const files = await this.listFiles(projectId);
    const pathFilter = options.path !== undefined ? normalizeProjectPath(options.path) : undefined;
    const limit = options.limit ?? 100;
    const targets = files
      .filter((file) => file.is_multiplayable)
      .filter((file) => {
        if (!pathFilter) return true;
        if (file.id === options.path) return true;
        if (file.name === pathFilter) return true;
        const prefix = pathFilter.endsWith("/") ? pathFilter : `${pathFilter}/`;
        return file.name.startsWith(prefix);
      })
      .filter((file) => !options.glob || matchGlob(file.name, options.glob));

    const matches: GrepMatch[] = [];
    let totalMatches = 0;
    for (const file of targets) {
      const bytes = await this.downloadFileYjs(projectId, file.id);
      const content = decodeYjsText(bytes);
      const result = searchInContent(file.name, content, {
        pattern: options.pattern,
        literal: options.literal,
        ignoreCase: options.ignoreCase,
        context: options.context,
        limit,
      });
      totalMatches += result.totalMatches;
      matches.push(...result.matches);
    }
    const shown = matches.slice(0, limit);
    return {
      matches: shown,
      totalMatches,
      filesSearched: targets.length,
      truncated: totalMatches > shown.length,
    };
  }

  async findAndReplace(
    projectId: string,
    options: FindAndReplaceOptions,
  ): Promise<FindAndReplaceResult> {
    const rules: ReplacementRule[] = resolveReplacementRules(options);
    const output: ReplacementOutput = options.output ?? "summary";
    let targets: TypstFileMeta[];
    if (options.filePath) {
      const file = await this.resolveFile(projectId, options.filePath);
      if (!file.is_multiplayable) {
        throw apiError(
          400,
          ["NOT_MULTIPLAYABLE"],
          `File "${file.name}" is a binary blob and cannot be text-edited`,
        );
      }
      targets = [file];
    } else {
      const files = await this.listFiles(projectId);
      targets = files.filter(
        (file) =>
          file.is_multiplayable && (!options.glob || matchGlob(file.name, options.glob)),
      );
    }

    const filesModified: FindAndReplaceResult["filesModified"] = [];
    let totalReplacements = 0;
    for (const file of targets) {
      const result = await this.withFileLock(projectId, file.id, async () => {
        const remote = await this.downloadFileYjs(projectId, file.id);
        const content = decodeYjsText(remote);
        const replaced = replaceBatchInContent(file.name, content, rules, output);
        if (replaced.updatedText === content) return null;
        if (!options.dryRun) {
          const { encodedUpdate } = replaceYjsText(remote, replaced.updatedText);
          await this.saveYjsUpdate(projectId, file.id, encodedUpdate);
        }
        return replaced;
      });
      if (!result) continue;
      totalReplacements += result.replacementCount;
      filesModified.push({
        file,
        replacementsCount: result.replacementCount,
        replacementCounts: result.replacementCounts,
        ...(result.firstChangedLine !== undefined
          ? { firstChangedLine: result.firstChangedLine }
          : {}),
        ...(result.diff !== undefined ? { diff: result.diff } : {}),
        ...(result.patch !== undefined ? { patch: result.patch } : {}),
      });
    }
    return {
      filesModified,
      totalReplacements,
      dryRun: Boolean(options.dryRun),
    };
  }
}

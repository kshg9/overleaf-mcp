import { isTrackChangesOnForUser, type FlatEntity, type ProjectEntity } from "../api/projectTypes.js";
import type { CompileResponse } from "../api/compileTypes.js";

export interface ActiveProject {
  projectId: string;
  name: string;
  project: ProjectEntity;
  entities: FlatEntity[];
  trackChangesOnForMe: boolean;
  rootDocId?: string;
  rootDocPath?: string;
  lastCompile?: CompileResponse;
}

export function setLastCompile(ap: ActiveProject, result: CompileResponse): void {
  ap.lastCompile = result;
}

export type ProjectAccess = "read" | "write";

export type ProjectResolution =
  | { ok: true; ap: ActiveProject; switchedFrom?: ActiveProject }
  | { ok: false; error: string };

export interface ProjectSession {
  getActiveProject(): ActiveProject | null;
  open(projectId: string, opts?: { fresh?: boolean }): Promise<ActiveProject>;
}

/**
 * Decides which project a tool call acts on. A gateway may run one server per
 * MCP session, so every project tool accepts an explicit `project_id`. Reads
 * with a different id may switch the active project, but they must never
 * silently retarget writes: a write without `project_id` only proceeds on the
 * project the agent last confirmed — via open_project or a write naming it.
 * Re-opening that project ourselves is not an option: open() clears the doc
 * cache, dropping the stale-read baseline edit_file relies on.
 */
export class ProjectSelector {
  private writeTarget: string | null = null;

  constructor(private readonly session: ProjectSession) {}

  /**
   * open_project: switch and confirm as the write target. Always rejoins, so
   * an explicit open_project returns the server's current file tree even if a
   * structural change was missed while the socket was connected.
   */
  async select(projectId: string): Promise<ActiveProject> {
    const ap = await this.session.open(projectId, { fresh: true });
    this.writeTarget = ap.projectId;
    return ap;
  }

  /** Throws only when opening an explicitly requested project fails. */
  async resolve(projectId: string | undefined, access: ProjectAccess): Promise<ProjectResolution> {
    const current = this.session.getActiveProject();
    if (!projectId) {
      if (!current) {
        return {
          ok: false,
          error:
            "No project is open in this session. Pass project_id from list_projects or open_project, or call open_project in the same session.",
        };
      }
      if (access === "write" && current.projectId !== this.writeTarget) {
        return {
          ok: false,
          error:
            `Active project changed to "${current.name}" (${current.projectId}) by a read. ` +
            "Pass project_id, or call open_project, to confirm where this edit should go.",
        };
      }
      return { ok: true, ap: current };
    }
    const ap = current?.projectId === projectId ? current : await this.session.open(projectId);
    if (access === "write") this.writeTarget = ap.projectId;
    return { ok: true, ap, switchedFrom: current && current !== ap ? current : undefined };
  }
}

export function findByPathIn(ap: ActiveProject | null, path: string): FlatEntity | undefined {
  if (!ap) return undefined;
  const normalized = path.replace(/^\/+/, "");
  return ap.entities.find((e) => e.path === normalized);
}

export function docPathById(ap: ActiveProject): Map<string, string> {
  const m = new Map<string, string>();
  for (const e of ap.entities) if (e.kind === "doc") m.set(e.id, e.path);
  return m;
}

/**
 * Replace the project's track-changes state (the `{ [userId | "__guests__"]: boolean }`
 * map the web client keeps in `project.trackChangesState`) and recompute
 * `trackChangesOnForMe`, which decides whether the server forces tracking.
 */
export function applyTrackChangesState(ap: ActiveProject, state: unknown, userId: string): void {
  delete ap.project.track_changes_state;
  ap.project.trackChangesState = state;
  ap.trackChangesOnForMe = isTrackChangesOnForUser(ap.project, userId);
}

// ---- file-tree bookkeeping ----
// Structural changes (new/renamed/moved/deleted entities) are applied to the
// cached flat tree directly, so later path lookups work without re-opening the
// project (which would also clear the doc cache and its stale-read baselines).

export function rootFolderId(ap: ActiveProject): string | undefined {
  return ap.project.rootFolder?.[0]?._id;
}

export function folderIdForPath(ap: ActiveProject, folderPath: string): string | undefined {
  const p = folderPath.replace(/^\/+|\/+$/g, "");
  if (p === "") return rootFolderId(ap);
  return ap.entities.find((e) => e.kind === "folder" && e.path === p)?.id;
}

export function addEntity(
  ap: ActiveProject,
  kind: FlatEntity["kind"],
  id: string,
  name: string,
  parentFolderId: string,
): FlatEntity {
  const parent = ap.entities.find((e) => e.kind === "folder" && e.id === parentFolderId);
  const path = parent ? `${parent.path}/${name}` : name;
  const entity: FlatEntity = { kind, id, path, name, parentFolderId };
  ap.entities = ap.entities.filter((e) => e.id !== id).concat(entity);
  return entity;
}

/** Rename and/or move an entity; a folder's descendants get their paths rewritten. */
export function relocateEntity(
  ap: ActiveProject,
  id: string,
  changes: { name?: string; parentFolderId?: string },
): void {
  const entity = ap.entities.find((e) => e.id === id);
  if (!entity) return;
  const oldPath = entity.path;
  const name = changes.name ?? entity.name;
  const parentFolderId = changes.parentFolderId ?? entity.parentFolderId;
  const parent = ap.entities.find((e) => e.kind === "folder" && e.id === parentFolderId);
  const newPath = parent ? `${parent.path}/${name}` : name;
  entity.name = name;
  entity.parentFolderId = parentFolderId;
  entity.path = newPath;
  if (entity.kind === "folder") {
    for (const e of ap.entities) {
      if (e.path.startsWith(`${oldPath}/`)) e.path = newPath + e.path.slice(oldPath.length);
    }
  }
  if (ap.rootDocId === id) ap.rootDocPath = newPath;
}

/** Remove an entity; returns doc ids removed so the session can drop their cache entries. */
export function removeEntity(ap: ActiveProject, id: string): string[] {
  const entity = ap.entities.find((e) => e.id === id);
  if (!entity) return [];
  const prefix = `${entity.path}/`;
  const droppedDocs: string[] = [];
  for (const e of ap.entities) {
    if (e.kind === "doc" && (e.id === id || (entity.kind === "folder" && e.path.startsWith(prefix)))) {
      droppedDocs.push(e.id);
    }
  }
  ap.entities = ap.entities.filter((e) => e.id !== id && !(entity.kind === "folder" && e.path.startsWith(prefix)));
  return droppedDocs;
}

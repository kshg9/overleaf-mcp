// Wire shapes for typst.app GraphQL and normalized snake_case output used by
// MCP tools.

export interface TypstAgent {
  id: string;
  name: string | null;
  avatar?: string | null;
}

export interface TypstProjectAccess {
  can_write: boolean;
  can_review: boolean;
  can_manage: boolean;
}

export interface TypstProjectSummary {
  id: string;
  name: string;
  created?: number | string;
  modified?: number | string;
  owner?: TypstAgent;
  access?: TypstProjectAccess;
  folder?: { id: string; name?: string } | null;
  previewed?: string | null;
  pinned_version?: string | null;
}

export interface TypstFileMeta {
  id: string;
  name: string;
  is_multiplayable: boolean;
  last_change: { date: number | string };
  size: number;
  version: number | string;
  magic_kind?: string | null;
  etag?: string | null;
}

export interface TypstProjectDetail extends TypstProjectSummary {
  files: TypstFileMeta[];
  share_link_read_only?: string | null;
  share_link_review_only?: string | null;
  share_link_read_write?: string | null;
  settings?: string | null;
}

export interface RawTypstAgent {
  id: string;
  name: string | null;
  avatar?: string | null;
}

export interface RawTypstProjectAccess {
  canWrite: boolean;
  canReview: boolean;
  canManage: boolean;
}

export interface RawTypstProject {
  id: string;
  name: string;
  created?: number | string;
  modified?: number | string;
  owner?: RawTypstAgent | null;
  access?: RawTypstProjectAccess | null;
  folder?: { id: string; name?: string } | null;
  previewed?: string | null;
  pinnedVersion?: string | null;
}

export interface RawTypstFileMeta {
  id: string;
  name: string;
  isMultiplayable: boolean;
  lastChange?: { date?: number | string } | null;
  size?: number | null;
  version: number | string;
  magicKind?: string | null;
  etag?: string | null;
}

export interface RawTypstProjectDetail extends RawTypstProject {
  files: RawTypstFileMeta[];
  shareLinkReadOnly?: string | null;
  shareLinkReviewOnly?: string | null;
  shareLinkReadWrite?: string | null;
  settings?: string | null;
}

function normalizeAgent(raw: RawTypstAgent | null | undefined): TypstAgent | undefined {
  if (!raw) return undefined;
  return {
    id: raw.id,
    name: raw.name ?? null,
    ...(raw.avatar !== undefined ? { avatar: raw.avatar } : {}),
  };
}

export function normalizeProject(raw: RawTypstProject): TypstProjectSummary {
  const owner = normalizeAgent(raw.owner);
  return {
    id: raw.id,
    name: raw.name,
    ...(raw.created !== undefined ? { created: raw.created } : {}),
    ...(raw.modified !== undefined ? { modified: raw.modified } : {}),
    ...(owner ? { owner } : {}),
    ...(raw.access
      ? {
          access: {
            can_write: Boolean(raw.access.canWrite),
            can_review: Boolean(raw.access.canReview),
            can_manage: Boolean(raw.access.canManage),
          },
        }
      : {}),
    ...(raw.folder ? { folder: raw.folder } : {}),
    ...(raw.previewed !== undefined ? { previewed: raw.previewed } : {}),
    ...(raw.pinnedVersion !== undefined ? { pinned_version: raw.pinnedVersion } : {}),
  };
}

export function normalizeFile(raw: RawTypstFileMeta): TypstFileMeta {
  return {
    id: raw.id,
    name: raw.name,
    is_multiplayable: Boolean(raw.isMultiplayable),
    last_change: { date: raw.lastChange?.date ?? 0 },
    size: raw.size ?? 0,
    version: raw.version,
    ...(raw.magicKind !== undefined ? { magic_kind: raw.magicKind } : {}),
    ...(raw.etag !== undefined ? { etag: raw.etag } : {}),
  };
}

export function normalizeProjectDetail(raw: RawTypstProjectDetail): TypstProjectDetail {
  return {
    ...normalizeProject(raw),
    files: (raw.files ?? []).map(normalizeFile),
    ...(raw.shareLinkReadOnly !== undefined ? { share_link_read_only: raw.shareLinkReadOnly } : {}),
    ...(raw.shareLinkReviewOnly !== undefined ? { share_link_review_only: raw.shareLinkReviewOnly } : {}),
    ...(raw.shareLinkReadWrite !== undefined ? { share_link_read_write: raw.shareLinkReadWrite } : {}),
    ...(raw.settings !== undefined ? { settings: raw.settings } : {}),
  };
}

export interface TypstIdentity {
  baseUrl: string;
  cookie: string;
  userId: string;
  userEmail: string;
  name?: string;
}

export interface TypstSessionUser {
  id: string;
  name: string | null;
  email?: { id?: string; address: string; confirmed?: boolean } | null;
}

export interface TypstConnectionSummary {
  state: "connected" | "needs_reauth" | "none";
  email?: string;
  typst_user_id?: string;
  name?: string;
  saved_at?: string;
}

//
// Project and file-tree management: create a project, create docs/folders,
// upload binary files, rename, move and delete entities. Routes and body
// shapes follow services/web/app/src/Features/Editor/EditorRouter.mjs,
// EditorHttpController.mjs and Uploads/UploadsRouter.mjs.

import { z } from "zod";

import { asJson, expectOk, olDelete, olPostForm, olPostJson } from "../api/http.js";
import {
  addEntity,
  folderIdForPath,
  relocateEntity,
  removeEntity,
  rootFolderId,
  type ActiveProject,
} from "../session/activeProject.js";
import type { SessionContext } from "../session/context.js";
import { prepareBaseline, submitAndVerify } from "../ot/editPipeline.js";
import { base64ToBytes } from "../util/base64.js";
import { fail, failFrom, projectIdArg, projectTool } from "./project.js";
import { defineTool, type ToolDefinition } from "./types.js";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export function splitPath(path: string): { folder: string; name: string } {
  const clean = path.replace(/^\/+|\/+$/g, "");
  const i = clean.lastIndexOf("/");
  return i < 0 ? { folder: "", name: clean } : { folder: clean.slice(0, i), name: clean.slice(i + 1) };
}

// Find the folder for `folderPath`, creating missing levels when asked.
async function ensureFolder(ctx: SessionContext, ap: ActiveProject, folderPath: string, create: boolean): Promise<string> {
  const existing = folderIdForPath(ap, folderPath);
  if (existing) return existing;
  if (!create) throw new Error(`Folder '${folderPath}' does not exist. Pass create_parents: true or create it with create_folder.`);
  const { folder: parentPath, name } = splitPath(folderPath);
  const parentId = await ensureFolder(ctx, ap, parentPath, true);
  return (await postFolder(ctx, ap, name, parentId)).id;
}

async function postFolder(ctx: SessionContext, ap: ActiveProject, name: string, parentId: string) {
  const res = await olPostJson(ctx, `project/${ap.projectId}/folder`, { name, parent_folder_id: parentId }, {}, { csrfInBody: false });
  const folder = await asJson<{ _id: string; name: string }>(res, "POST /folder");
  return addEntity(ap, "folder", folder._id, folder.name ?? name, parentId);
}

const CreateProjectSchema = z.object({
  name: z.string().min(1).max(150).describe("Name of the new project."),
  template: z
    .enum(["none", "example"])
    .default("none")
    .describe("'none' (default) creates a blank project with a minimal main.tex; 'example' uses Overleaf's example project."),
});

const CreateDocSchema = z.object({
  project_id: projectIdArg,
  path: z.string().min(1).describe("Project-relative path of the new doc, e.g. 'sec/related.tex'."),
  content: z.string().default("").describe("Initial text. Written as a direct (untracked) edit right after creation, like pasting into a new file."),
  create_parents: z.boolean().default(true).describe("Create missing parent folders (default: true)."),
});

const CreateFolderSchema = z.object({
  project_id: projectIdArg,
  path: z.string().min(1).describe("Project-relative path of the new folder, e.g. 'figures/plots'. Missing parents are created."),
});

const UploadSchema = z.object({
  project_id: projectIdArg,
  path: z.string().min(1).describe("Destination path in the project, e.g. 'figures/teaser.pdf'. An existing file at this path is replaced."),
  content_base64: z.string().describe("File content encoded as base64. Decoded size is capped at 10 MiB."),
  create_parents: z.boolean().default(true).describe("Create missing parent folders (default: true)."),
});

const RenameSchema = z.object({
  project_id: projectIdArg,
  path: z.string().min(1).describe("Current project-relative path of the doc, file or folder."),
  new_name: z.string().min(1).describe("New name (not a path; use move_entity to change folders)."),
});

const MoveSchema = z.object({
  project_id: projectIdArg,
  path: z.string().min(1).describe("Project-relative path of the doc, file or folder to move."),
  to_folder: z.string().describe("Destination folder path; '' for the project root."),
});

const DeleteSchema = z.object({
  project_id: projectIdArg,
  path: z.string().min(1).describe("Project-relative path of the doc, file or folder to delete. Folders are deleted with their contents."),
});

export function projectFilesTools(): ToolDefinition[] {
  return [
    defineTool(
      "create_project",
      {
        title: "Create a new Overleaf project",
        description: "Creates a new project owned by the logged-in user and returns its id. Open it with open_project.",
        inputSchema: CreateProjectSchema.shape,
      },
      async (ctx, args) => {
        try {
          const res = await olPostJson(ctx, "project/new", { projectName: args.name, template: args.template }, {}, { csrfInBody: false });
          const body = await asJson<{ project_id: string }>(res, "POST /project/new");
          return {
            content: [{ type: "text", text: `Created project "${args.name}" (${body.project_id}).` }],
            structuredContent: { project_id: body.project_id, name: args.name },
          };
        } catch (err) {
          return failFrom("Failed to create project", err);
        }
      },
    ),

    defineTool(
      "create_doc",
      {
        title: "Create a new text doc",
        description: "Creates a new .tex/.bib/... doc at `path`, optionally with initial content. Fails if the path already exists.",
        inputSchema: CreateDocSchema.shape,
      },
      async (ctx, args) =>
        projectTool<z.infer<typeof CreateDocSchema>>(ctx, "write", async (a, ap) => {
          try {
            if (ctx.findByPath(a.path)) return fail(`'${a.path}' already exists.`);
            const { folder, name } = splitPath(a.path);
            const parentId = await ensureFolder(ctx, ap, folder, a.create_parents);
            const res = await olPostJson(ctx, `project/${ap.projectId}/doc`, { name, parent_folder_id: parentId }, {}, { csrfInBody: false });
            const doc = await asJson<{ _id: string; name?: string }>(res, "POST /doc");
            const entity = addEntity(ap, "doc", doc._id, doc.name ?? name, parentId);
            let written = false;
            if (a.content) {
              const base = await prepareBaseline(ctx, entity, { strict_version: true });
              if (!base.ok) return base.response;
              await submitAndVerify(ctx, {
                ap, entity, cached: base.cached, preEditText: "", expectedText: a.content,
                ops: [{ p: 0, i: a.content }], track: "off",
              });
              written = true;
            }
            return {
              content: [{ type: "text", text: `Created doc '${entity.path}'${written ? ` with ${a.content.length} chars` : ""}.` }],
              structuredContent: { path: entity.path, doc_id: entity.id, content_written: written },
            };
          } catch (err) {
            return failFrom("Failed to create doc", err);
          }
        })(args),
    ),

    defineTool(
      "create_folder",
      {
        title: "Create a folder",
        description: "Creates a folder (and any missing parents) at `path`.",
        inputSchema: CreateFolderSchema.shape,
        annotations: { idempotentHint: true },
      },
      async (ctx, args) =>
        projectTool<z.infer<typeof CreateFolderSchema>>(ctx, "write", async (a, ap) => {
          try {
            const existed = Boolean(folderIdForPath(ap, a.path));
            const id = await ensureFolder(ctx, ap, a.path, true);
            return {
              content: [{ type: "text", text: existed ? `Folder '${a.path}' already exists.` : `Created folder '${a.path}'.` }],
              structuredContent: { path: a.path.replace(/^\/+|\/+$/g, ""), folder_id: id, created: !existed },
            };
          } catch (err) {
            return failFrom("Failed to create folder", err);
          }
        })(args),
    ),

    defineTool(
      "upload_file",
      {
        title: "Upload a binary file (figure, PDF, ...)",
        description:
          "Uploads a file from base64 (`content_base64`) to `path` in the project, replacing an existing file of the same name. " +
          "Use for figures and other binary assets; use create_doc / edit_file for text. " +
          "overleaf-mcp does not read local files: the decoded payload is capped at 10 MiB.",
        inputSchema: UploadSchema.shape,
      },
      async (ctx, args) =>
        projectTool<z.infer<typeof UploadSchema>>(ctx, "write", async (a, ap) => {
          try {
            const bytes = base64ToBytes(a.content_base64);
            if (bytes.length > MAX_UPLOAD_BYTES) {
              return fail(`File too large: ${bytes.length} bytes (maximum ${MAX_UPLOAD_BYTES} bytes).`);
            }
            const { folder, name } = splitPath(a.path);
            const folderId = await ensureFolder(ctx, ap, folder, a.create_parents);
            const form = new FormData();
            form.append("name", name);
            form.append("type", "application/octet-stream");
            const uploadBuffer = new ArrayBuffer(bytes.length);
            new Uint8Array(uploadBuffer).set(bytes);
            form.append("qqfile", new Blob([uploadBuffer]), name);
            const res = await olPostForm(ctx, `Project/${ap.projectId}/upload?folder_id=${folderId}`, form);
            const body = await asJson<{ success?: boolean; entity_id?: string; entity_type?: string; error?: string }>(res, "POST /upload");
            if (!body.success || !body.entity_id) return fail(`Upload rejected: ${body.error ?? JSON.stringify(body)}`);
            const kind = body.entity_type === "doc" ? "doc" : "file";
            const entity = addEntity(ap, kind, body.entity_id, name, folderId);
            return {
              content: [
                {
                  type: "text",
                  text: `Uploaded base64 content (${bytes.length} bytes) to '${entity.path}' (${kind}).`,
                },
              ],
              structuredContent: { path: entity.path, entity_id: entity.id, entity_type: kind, bytes: bytes.length },
            };
          } catch (err) {
            return failFrom("Failed to upload", err);
          }
        })(args),
    ),

    defineTool(
      "rename_entity",
      {
        title: "Rename a doc, file or folder",
        description: "Renames the entity at `path` to `new_name`, keeping it in the same folder.",
        inputSchema: RenameSchema.shape,
      },
      async (ctx, args) =>
        projectTool<z.infer<typeof RenameSchema>>(ctx, "write", async (a, ap) => {
          try {
            const entity = ctx.findByPath(a.path);
            if (!entity) return fail(`Path not found: '${a.path}'.`);
            const res = await olPostJson(ctx, `project/${ap.projectId}/${entity.kind}/${entity.id}/rename`, { name: a.new_name }, {}, { csrfInBody: false });
            await expectOk(res, `POST /${entity.kind}/${entity.id}/rename`);
            relocateEntity(ap, entity.id, { name: a.new_name });
            return {
              content: [{ type: "text", text: `Renamed '${a.path}' to '${entity.path}'.` }],
              structuredContent: { old_path: a.path, path: entity.path, id: entity.id, kind: entity.kind },
            };
          } catch (err) {
            return failFrom("Failed to rename", err);
          }
        })(args),
    ),

    defineTool(
      "move_entity",
      {
        title: "Move a doc, file or folder",
        description: "Moves the entity at `path` into the folder `to_folder` ('' for the project root). The folder must exist.",
        inputSchema: MoveSchema.shape,
      },
      async (ctx, args) =>
        projectTool<z.infer<typeof MoveSchema>>(ctx, "write", async (a, ap) => {
          try {
            const entity = ctx.findByPath(a.path);
            if (!entity) return fail(`Path not found: '${a.path}'.`);
            const folderId = folderIdForPath(ap, a.to_folder) ?? (a.to_folder === "" ? rootFolderId(ap) : undefined);
            if (!folderId) return fail(`Folder not found: '${a.to_folder}'.`);
            const res = await olPostJson(ctx, `project/${ap.projectId}/${entity.kind}/${entity.id}/move`, { folder_id: folderId }, {}, { csrfInBody: false });
            await expectOk(res, `POST /${entity.kind}/${entity.id}/move`);
            relocateEntity(ap, entity.id, { parentFolderId: folderId });
            return {
              content: [{ type: "text", text: `Moved '${a.path}' to '${entity.path}'.` }],
              structuredContent: { old_path: a.path, path: entity.path, id: entity.id, kind: entity.kind },
            };
          } catch (err) {
            return failFrom("Failed to move", err);
          }
        })(args),
    ),

    defineTool(
      "delete_entity",
      {
        title: "Delete a doc, file or folder",
        description:
          "Deletes the entity at `path` (a folder with all its contents). Overleaf keeps deleted files in the project history, " +
          "from where they can be restored in the web editor.",
        inputSchema: DeleteSchema.shape,
        annotations: { destructiveHint: true },
      },
      async (ctx, args) =>
        projectTool<z.infer<typeof DeleteSchema>>(ctx, "write", async (a, ap) => {
          try {
            const entity = ctx.findByPath(a.path);
            if (!entity) return fail(`Path not found: '${a.path}'.`);
            if (entity.id === ap.rootDocId) return fail(`'${a.path}' is the project's main document; set another root doc first.`);
            const res = await olDelete(ctx, `project/${ap.projectId}/${entity.kind}/${entity.id}`);
            await expectOk(res, `DELETE /${entity.kind}/${entity.id}`);
            for (const docId of removeEntity(ap, entity.id)) ctx.dropDoc(docId);
            return {
              content: [{ type: "text", text: `Deleted ${entity.kind} '${a.path}'.` }],
              structuredContent: { path: a.path, id: entity.id, kind: entity.kind, deleted: true },
            };
          } catch (err) {
            return failFrom("Failed to delete", err);
          }
        })(args),
    ),
  ];
}

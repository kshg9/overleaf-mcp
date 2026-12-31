import { z } from "zod";

import { expectOk, olGet } from "../api/http.js";
import { bytesToBase64, decodeUtf8, utf8ByteLength } from "../util/base64.js";
import { errorText } from "../util/error.js";
import { logger } from "../util/logger.js";
import { failFrom, projectIdArg, projectTool } from "./project.js";
import { defineTool, type ToolDefinition } from "./types.js";

const Schema = z.object({
  project_id: projectIdArg,
  path: z
    .string()
    .min(1)
    .optional()
    .describe("Project-relative path of the file, e.g. 'main.tex' or 'chapters/intro.tex'. If omitted, defaults to the project's root doc (visible as `root_doc_path` in `open_project`'s response)."),
});

const BINARY_EXTS = new Set([
  "png", "jpg", "jpeg", "gif", "bmp", "tif", "tiff", "webp", "svg",
  "pdf", "eps", "ps", "ai",
  "zip", "tar", "gz", "bz2", "7z",
  "ttf", "otf", "woff", "woff2",
]);
function mimeForName(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "png": return "image/png";
    case "jpg":
    case "jpeg": return "image/jpeg";
    case "gif": return "image/gif";
    case "bmp": return "image/bmp";
    case "webp": return "image/webp";
    case "tif":
    case "tiff": return "image/tiff";
    case "svg": return "image/svg+xml";
    case "pdf": return "application/pdf";
    case "zip": return "application/zip";
    case "ttf": return "font/ttf";
    case "otf": return "font/otf";
    case "woff": return "font/woff";
    case "woff2": return "font/woff2";
    default: return "application/octet-stream";
  }
}

export function readFileTools(): ToolDefinition[] {
  return [
    defineTool(
      "read_file",
      {
        title: "Read a file from the open Overleaf project",
        description:
          "Reads the contents of a file by project-relative path. Pass project_id to read without a prior open_project in this session. " +
          "For text docs (.tex, .bib, .md, etc.) the full text appears in both the `content` array and `structuredContent.text`; metadata (version, line/byte counts, ranges, tracked-change/comment counts) is in `structuredContent`. " +
          "For binary files (images, PDFs) base64 is in `content` and `structuredContent.base64`, with MIME type alongside.",
        inputSchema: Schema.shape,
        annotations: { readOnlyHint: true },
      },
      async (ctx, args) =>
        projectTool<z.infer<typeof Schema>>(ctx, "read", async (a, ap) => {
          const resolvedPath = a.path ?? ap.rootDocPath;
          if (!resolvedPath) {
            return { content: [{ type: "text", text: "No path provided and the project has no configured root doc. Pass a `path` from `list_files`." }], isError: true };
          }
          const entity = ctx.findByPath(resolvedPath);
          if (!entity) {
            return {
              content: [{ type: "text", text: `Path not found in project: '${resolvedPath}'. Use list_files to inspect available paths.` }],
              isError: true,
            };
          }
          if (entity.kind === "folder") {
            return { content: [{ type: "text", text: `'${resolvedPath}' is a folder, not a file.` }], isError: true };
          }
          try {
            if (entity.kind === "doc") {
              const doc = await ctx.joinDoc(entity.id);
              const text = doc.docLines.join("\n");
              // Pin the doc cache to exactly what the agent just saw, so a later
              // edit_file uses the same baseline. If the server has moved on
              // (concurrent edit) between read and edit, the resulting op will be
              // sent with a stale `v` and the server will reject or transform —
              // either is correct behavior, but we no longer silently overwrite.
              ctx.updateDoc(entity.id, text, doc.version);
              const ranges = doc.ranges as { changes?: unknown[]; comments?: unknown[] } | undefined | null;
              const changeCount = Array.isArray(ranges?.changes) ? ranges.changes.length : 0;
              const commentCount = Array.isArray(ranges?.comments) ? ranges.comments.length : 0;
              return {
                content: [{ type: "text", text }],
                structuredContent: {
                  path: entity.path,
                  doc_id: entity.id,
                  kind: "doc",
                  text,
                  version: doc.version,
                  line_count: doc.docLines.length,
                  byte_count: utf8ByteLength(text),
                  has_ranges: doc.ranges !== undefined && doc.ranges !== null,
                  tracked_change_count: changeCount,
                  comment_count: commentCount,
                  // Surface up to the 5 most recent tracked-change entries so the
                  // agent (and our tests) can see what's in the review panel.
                  recent_changes: Array.isArray(ranges?.changes) ? ranges.changes.slice(-5) : [],
                },
              };
            }
            // Binary fileRef: HTTP download.
            const res = await olGet(ctx, `project/${ap.projectId}/file/${entity.id}`);
            await expectOk(res, `GET project/${ap.projectId}/file/${entity.id}`);
            const buf = new Uint8Array(await res.arrayBuffer());
            const ext = entity.name.split(".").pop()?.toLowerCase() ?? "";
            const looksText = !BINARY_EXTS.has(ext) && buf.length > 0 && buf.subarray(0, Math.min(2048, buf.length)).every((b) => b === 9 || b === 10 || b === 13 || (b >= 32 && b < 127) || b >= 128);
            if (looksText) {
              const text = decodeUtf8(buf);
              return {
                content: [{ type: "text", text }],
                structuredContent: { path: entity.path, file_id: entity.id, kind: "file", text, byte_count: buf.length, encoding: "utf8" },
              };
            }
            const base64 = bytesToBase64(buf);
            return {
              content: [
                { type: "text", text: `(binary file, ${buf.length} bytes, base64 below)` },
                { type: "text", text: base64 },
              ],
              structuredContent: {
                path: entity.path,
                file_id: entity.id,
                kind: "file",
                base64,
                byte_count: buf.length,
                mime_type: mimeForName(entity.name),
                encoding: "base64",
              },
            };
          } catch (err) {
            logger.error("read_file failed", errorText(err));
            return failFrom(`Failed to read '${resolvedPath}'`, err);
          }
        })(args),
    ),
  ];
}

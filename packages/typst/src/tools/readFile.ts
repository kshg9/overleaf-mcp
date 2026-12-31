import { z } from "zod";

import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { fail, failFrom, filePathArg, projectIdArg } from "./project.js";

const Schema = z.object({
  project_id: projectIdArg,
  file_path: filePathArg,
  offset: z.number().int().min(1).optional().describe("Line number to start reading from (1-indexed)."),
  limit: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Maximum complete lines to read (default: 200). Use next_offset to continue."),
  max_bytes: z
    .number()
    .int()
    .min(1)
    .max(1048576)
    .optional()
    .describe("Maximum returned source bytes including line-number prefixes (default: 16384, max 1 MiB)."),
  line_numbers: z
    .boolean()
    .optional()
    .describe("Prefix each line with its 1-indexed line number."),
  output: z
    .enum(["compact", "full"])
    .optional()
    .describe("compact (default): minimal metadata; full: include all file metadata."),
});

export function readFileTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_read_file",
      {
        title: "Read a file from typst.app",
        description:
          "Reads a typst.app text file in bounded pages (default 200 lines / 16 KiB) and returns content_hash for safe edits. " +
          "Binary assets are returned as base64 with MIME type metadata.",
        inputSchema: Schema.shape,
        annotations: { readOnlyHint: true },
      },
      async (ctx, args) => {
        try {
          const result = await ctx.readFile(args.project_id, args.file_path, {
            ...(args.offset !== undefined ? { offset: args.offset } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
            ...(args.max_bytes !== undefined ? { maxBytes: args.max_bytes } : {}),
            ...(args.line_numbers !== undefined ? { lineNumbers: args.line_numbers } : {}),
          });
          const file = result.file;
          const full = args.output === "full";
          const base = {
            file_id: file.id,
            path: file.name,
            encoding: result.encoding,
            ...(full
              ? {
                  size: file.size,
                  version: file.version,
                  is_multiplayable: file.is_multiplayable,
                  last_change: file.last_change,
                }
              : {}),
          };
          if (result.encoding === "utf-8") {
            const payload = {
              ...base,
              content: result.content ?? "",
              content_hash: result.contentHash,
              total_lines: result.totalLines,
              start_line: result.startLine,
              end_line: result.endLine,
              truncated: result.truncated,
              ...(result.nextOffset !== undefined ? { next_offset: result.nextOffset } : {}),
              ...(result.truncatedBy !== undefined ? { truncated_by: result.truncatedBy } : {}),
            };
            return {
              content: [{ type: "text", text: result.content ?? "" }],
              structuredContent: payload,
            };
          }
          const payload = {
            ...base,
            base64: result.base64 ?? "",
            byte_count: result.byteCount ?? 0,
            ...(result.mimeType ? { mime_type: result.mimeType } : {}),
            is_image: Boolean(result.isImage),
          };
          return {
            content: [
              {
                type: "text",
                text: `(binary file, ${result.byteCount ?? 0} bytes, base64 below)`,
              },
              { type: "text", text: result.base64 ?? "" },
            ],
            structuredContent: payload,
          };
        } catch (err) {
          if (
            err instanceof Error &&
            /(positive integer|must not exceed|beyond end|needs .* bytes)/i.test(err.message)
          ) {
            return fail(err.message);
          }
          return failFrom(`Failed to read '${args.file_path}'`, err);
        }
      },
    ),
  ];
}

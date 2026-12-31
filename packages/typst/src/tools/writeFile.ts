import { z } from "zod";

import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { failFrom, filePathArg, jsonResult, projectIdArg } from "./project.js";

const Schema = z.object({
  project_id: projectIdArg,
  file_path: filePathArg,
  content: z.string().describe("Full UTF-8 text content to write."),
  expected_hash: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/)
    .optional()
    .describe(
      "Optional content_hash from typst_read_file. When provided, the write is rejected if the file changed since that read.",
    ),
});

export function writeFileTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_write_file",
      {
        title: "Create or overwrite a typst.app text file",
        description:
          "Creates or overwrites a text file (.typ, .bib, .toml, etc.) in a typst.app project, sending a Yjs CRDT update through the REST API. " +
          "Pass expected_hash from typst_read_file to avoid overwriting concurrent changes.",
        inputSchema: Schema.shape,
      },
      async (ctx, args) => {
        try {
          const result = await ctx.writeFile(args.project_id, args.file_path, args.content, {
            ...(args.expected_hash !== undefined ? { expectedHash: args.expected_hash } : {}),
          });
          return jsonResult({
            file: result.file,
            created: result.created,
            bytes_written: result.bytesWritten,
          });
        } catch (err) {
          return failFrom(`Failed to write '${args.file_path}'`, err);
        }
      },
    ),
  ];
}

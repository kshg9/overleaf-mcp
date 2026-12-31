import { z } from "zod";

import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { failFrom, filePathArg, jsonResult, projectIdArg } from "./project.js";

const Schema = z.object({
  project_id: projectIdArg,
  file_path: filePathArg.describe("Existing file path/name or file id to rename."),
  new_name: z.string().min(1).describe("New destination path/name inside the project."),
});

export function renameFileTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_rename_file",
      {
        title: "Rename or move a typst.app file",
        description: "Renames or moves a file inside a typst.app project.",
        inputSchema: Schema.shape,
      },
      async (ctx, args) => {
        try {
          const result = await ctx.renameFile(args.project_id, args.file_path, args.new_name);
          return jsonResult({ file_id: result.id, name: result.name });
        } catch (err) {
          return failFrom(`Failed to rename '${args.file_path}'`, err);
        }
      },
    ),
  ];
}

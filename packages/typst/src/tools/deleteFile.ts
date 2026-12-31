import { z } from "zod";

import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { failFrom, filePathArg, jsonResult, projectIdArg } from "./project.js";

const Schema = z.object({ project_id: projectIdArg, file_path: filePathArg });

export function deleteFileTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_delete_file",
      {
        title: "Delete a file from typst.app",
        description: "Deletes a file or binary asset from a typst.app project.",
        inputSchema: Schema.shape,
        annotations: { destructiveHint: true },
      },
      async (ctx, args) => {
        try {
          const result = await ctx.deleteFile(args.project_id, args.file_path);
          return jsonResult({
            project_id: args.project_id,
            deleted_id: result.deletedId,
            name: result.name,
          });
        } catch (err) {
          return failFrom(`Failed to delete '${args.file_path}'`, err);
        }
      },
    ),
  ];
}

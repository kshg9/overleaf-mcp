import { z } from "zod";

import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { failFrom, jsonResult, projectIdArg } from "./project.js";

const Schema = z.object({ project_id: projectIdArg });

export function listFilesTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_list_files",
      {
        title: "List files in a typst.app project",
        description:
          "Lists all files (multiplayer Yjs text files and binary asset blobs) in a typst.app project, with ids, paths, sizes and versions.",
        inputSchema: Schema.shape,
        annotations: { readOnlyHint: true },
      },
      async (ctx, args) => {
        try {
          const files = await ctx.listFiles(args.project_id);
          return jsonResult({ project_id: args.project_id, count: files.length, files });
        } catch (err) {
          return failFrom(`Failed to list files in typst.app project ${args.project_id}`, err);
        }
      },
    ),
  ];
}

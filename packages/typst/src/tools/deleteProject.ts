import { z } from "zod";

import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { failFrom, jsonResult, projectIdArg } from "./project.js";

const Schema = z.object({ project_id: projectIdArg });

export function deleteProjectTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_delete_project",
      {
        title: "Delete a typst.app project",
        description: "Permanently deletes a typst.app project by id.",
        inputSchema: Schema.shape,
        annotations: { destructiveHint: true },
      },
      async (ctx, args) => {
        try {
          const deleted = await ctx.deleteProject(args.project_id);
          return jsonResult({ project_id: args.project_id, deleted });
        } catch (err) {
          return failFrom(`Failed to delete typst.app project ${args.project_id}`, err);
        }
      },
    ),
  ];
}

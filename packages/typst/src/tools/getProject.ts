import { z } from "zod";

import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { failFrom, jsonResult, projectIdArg } from "./project.js";

const Schema = z.object({ project_id: projectIdArg });

export function getProjectTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_get_project",
      {
        title: "Get typst.app project details",
        description:
          "Returns metadata, access permissions, pinned compiler version and the full file list for a typst.app project.",
        inputSchema: Schema.shape,
        annotations: { readOnlyHint: true },
      },
      async (ctx, args) => {
        try {
          const project = await ctx.getProject(args.project_id);
          return jsonResult({ project });
        } catch (err) {
          return failFrom(`Failed to get typst.app project ${args.project_id}`, err);
        }
      },
    ),
  ];
}

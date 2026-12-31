import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { failFrom, jsonResult } from "./project.js";

export function listProjectsTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_list_projects",
      {
        title: "List typst.app projects",
        description:
          "Lists owned and shared projects in the connected typst.app account, with each project's id, name, owner, modified time and access flags.",
        inputSchema: {},
        annotations: { readOnlyHint: true, idempotentHint: true },
      },
      async (ctx) => {
        try {
          const result = await ctx.listProjects();
          const payload = {
            user: result.user,
            count: result.projects.length,
            projects: result.projects,
            external_projects: result.externalProjects,
          };
          return jsonResult(payload);
        } catch (err) {
          return failFrom("Failed to list typst.app projects", err);
        }
      },
    ),
  ];
}

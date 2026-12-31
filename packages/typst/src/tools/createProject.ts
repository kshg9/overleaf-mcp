import { z } from "zod";

import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { failFrom, jsonResult } from "./project.js";

const Schema = z.object({
  name: z.string().min(1).describe("Project title."),
  files: z
    .array(
      z.object({
        name: z.string().min(1).describe("File path/name, e.g. 'main.typ'."),
        content: z.string().describe("Initial UTF-8 text content."),
      }),
    )
    .optional()
    .describe("Optional initial files. Defaults to main.typ with a small starter document."),
  owner: z.string().optional().describe("Optional owner user/team id."),
  folder: z.string().optional().describe("Optional folder id."),
  pinned_version: z
    .string()
    .optional()
    .describe("Typst compiler version to pin (defaults to the typst.app default)."),
});

export function createProjectTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_create_project",
      {
        title: "Create a typst.app project",
        description: "Creates a new project on typst.app with optional initial .typ/.bib files.",
        inputSchema: Schema.shape,
        annotations: { destructiveHint: false },
      },
      async (ctx, args) => {
        try {
          const project = await ctx.createProject({
            name: args.name,
            ...(args.files ? { files: args.files } : {}),
            ...(args.owner ? { owner: args.owner } : {}),
            ...(args.folder ? { folder: args.folder } : {}),
            ...(args.pinned_version ? { pinnedVersion: args.pinned_version } : {}),
          });
          return jsonResult({ project });
        } catch (err) {
          return failFrom("Failed to create typst.app project", err);
        }
      },
    ),
  ];
}

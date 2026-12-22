import { z } from "zod";

import { projectIdArg, projectTool } from "./project.js";
import { defineTool, type ToolDefinition } from "./types.js";

const Schema = z.object({
  project_id: projectIdArg,
  kind: z
    .enum(["all", "doc", "file", "folder"])
    .default("all")
    .describe("Filter by entity kind. 'doc' = editable .tex/.md files, 'file' = binary assets (images, PDFs), 'folder' = directories."),
  path_contains: z.string().optional().describe("Case-insensitive substring filter on the project-relative path."),
});

export function listFilesTools(): ToolDefinition[] {
  return [
    defineTool(
      "list_files",
      {
        title: "List files in the open Overleaf project",
        description:
          "Returns the file tree of the currently open project as a flat list of project-relative paths. " +
          "Uses the cached file tree when the requested project is already active; otherwise project_id opens it first. " +
          "Each entity has a path (e.g. 'chapters/intro.tex'), an id, and a kind ('doc' | 'file' | 'folder').",
        inputSchema: Schema.shape,
        annotations: { readOnlyHint: true, idempotentHint: true },
      },
      async (ctx, args) =>
        projectTool<z.infer<typeof Schema>>(ctx, "read", async (a, ap) => {
          let entities = ap.entities;
          if (a.kind !== "all") entities = entities.filter((e) => e.kind === a.kind);
          if (a.path_contains) {
            const needle = a.path_contains.toLowerCase();
            entities = entities.filter((e) => e.path.toLowerCase().includes(needle));
          }
          entities = [...entities].sort((a, b) => a.path.localeCompare(b.path));
          const lines = entities.map((e) => `${e.kind.padEnd(6)} ${e.path}`);
          const text = lines.length === 0 ? "(no entities matched)" : lines.join("\n");
          return {
            content: [{ type: "text", text }],
            structuredContent: { project_id: ap.projectId, count: entities.length, entities },
          };
        })(args),
    ),
  ];
}

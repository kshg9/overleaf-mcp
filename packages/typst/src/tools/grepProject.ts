import { z } from "zod";

import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { errorText, fail, failFrom, jsonResult, projectIdArg } from "./project.js";

const Schema = z.object({
  project_id: projectIdArg,
  pattern: z.string().min(1).describe("Search pattern (regular expression or literal string)."),
  path: z.string().optional().describe("Optional directory or file path to restrict search."),
  glob: z.string().optional().describe("Optional glob pattern to filter files, e.g. '*.typ'."),
  ignore_case: z.boolean().optional().describe("Case-insensitive search (default: false)."),
  literal: z.boolean().optional().describe("Treat pattern as a literal string (default: false)."),
  context: z.number().int().min(0).optional().describe("Lines of context before and after each match (default: 0)."),
  limit: z.number().int().min(1).max(1000).optional().describe("Maximum matches to return (default: 100)."),
});

export function grepProjectTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_grep_project",
      {
        title: "Search a typst.app project",
        description:
          "Searches text files in a typst.app project for a literal string or regular expression, returning paths, line numbers and optional context lines.",
        inputSchema: Schema.shape,
        annotations: { readOnlyHint: true },
      },
      async (ctx, args) => {
        if (!args.literal) {
          try {
            new RegExp(args.pattern, args.ignore_case ? "i" : "");
          } catch (err) {
            return fail(`Invalid regular expression: ${errorText(err)}`);
          }
        }
        try {
          const result = await ctx.grepProject(args.project_id, {
            pattern: args.pattern,
            ...(args.path !== undefined ? { path: args.path } : {}),
            ...(args.glob !== undefined ? { glob: args.glob } : {}),
            ...(args.ignore_case !== undefined ? { ignoreCase: args.ignore_case } : {}),
            ...(args.literal !== undefined ? { literal: args.literal } : {}),
            ...(args.context !== undefined ? { context: args.context } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
          });
          return jsonResult({
            matches: result.matches,
            total_matches: result.totalMatches,
            files_searched: result.filesSearched,
            truncated: result.truncated,
          });
        } catch (err) {
          return failFrom("Failed to search project", err);
        }
      },
    ),
  ];
}

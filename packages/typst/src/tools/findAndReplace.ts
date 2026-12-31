import { z } from "zod";

import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { fail, failFrom, jsonResult, projectIdArg } from "./project.js";
import { truncateText } from "./truncate.js";
import type { ReplacementRule } from "../search.js";

const RuleSchema = z.object({
  pattern: z.string().min(1),
  replacement: z.string(),
  regex: z.boolean().optional(),
  ignore_case: z.boolean().optional(),
  limit: z.number().int().min(0).optional(),
});

const Schema = z.object({
  project_id: projectIdArg,
  pattern: z.string().optional().describe("Search pattern to replace (literal substring or regex)."),
  replacement: z.string().optional().describe("Replacement text (supports $1 captures when regex is true)."),
  replacements: z
    .array(RuleSchema)
    .min(1)
    .optional()
    .describe("Ordered replacement rules run sequentially per file with one save per changed file."),
  file_path: z.string().optional().describe("Optional file path/name to limit replacement to one file."),
  glob: z.string().optional().describe("Optional glob to filter project-wide target files."),
  regex: z.boolean().optional().describe("Treat pattern as a regular expression (default: false)."),
  ignore_case: z.boolean().optional().describe("Case-insensitive matching (default: false)."),
  limit: z.number().int().min(0).optional().describe("Maximum replacements per rule per file."),
  output: z
    .enum(["summary", "diff", "full"])
    .optional()
    .describe("summary: counts; diff: also display diff; full: also unified patch. Defaults to summary."),
  dry_run: z.boolean().optional().describe("Preview changes without saving (default: false)."),
  max_diff_bytes: z
    .number()
    .int()
    .min(1)
    .max(1048576)
    .optional()
    .describe("Byte budget per diff/patch field (default: 8192)."),
});

export function findAndReplaceTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_find_and_replace",
      {
        title: "Find and replace in typst.app",
        description:
          "Finds and replaces literal text or regular expressions in one file or project-wide. Use replacements to apply ordered rules with one save per file. " +
          "Supports dry_run previews and per-file mutation serialization. Project-wide changes are not atomic across files.",
        inputSchema: Schema.shape,
      },
      async (ctx, args) => {
        const hasSingle = args.pattern !== undefined || args.replacement !== undefined;
        if (args.replacements && hasSingle) {
          return fail("Use either replacements or pattern/replacement, not both.");
        }
        if (!args.replacements && (args.pattern === undefined || args.replacement === undefined)) {
          return fail("Provide replacements, or pattern and replacement.");
        }
        let rules: ReplacementRule[];
        if (args.replacements) {
          if (
            args.regex !== undefined ||
            args.ignore_case !== undefined ||
            args.limit !== undefined
          ) {
            return fail("For batch replacements, set regex, ignore_case and limit on each rule.");
          }
          rules = args.replacements.map((rule) => ({
            pattern: rule.pattern,
            replacement: rule.replacement,
            ...(rule.regex !== undefined ? { regex: rule.regex } : {}),
            ...(rule.ignore_case !== undefined ? { ignoreCase: rule.ignore_case } : {}),
            ...(rule.limit !== undefined ? { limit: rule.limit } : {}),
          }));
        } else {
          rules = [
            {
              pattern: args.pattern!,
              replacement: args.replacement!,
              ...(args.regex !== undefined ? { regex: args.regex } : {}),
              ...(args.ignore_case !== undefined ? { ignoreCase: args.ignore_case } : {}),
              ...(args.limit !== undefined ? { limit: args.limit } : {}),
            },
          ];
        }
        try {
          const output = args.output ?? (args.replacements ? "summary" : "full");
          const result = await ctx.findAndReplace(args.project_id, {
            replacements: rules,
            output,
            ...(args.file_path !== undefined ? { filePath: args.file_path } : {}),
            ...(args.glob !== undefined ? { glob: args.glob } : {}),
            ...(args.dry_run !== undefined ? { dryRun: args.dry_run } : {}),
          });
          const maxBytes = args.max_diff_bytes ?? 8192;
          const filesModified = result.filesModified.map((entry) => {
            const diff = entry.diff !== undefined ? truncateText(entry.diff, maxBytes) : undefined;
            const patch = entry.patch !== undefined ? truncateText(entry.patch, maxBytes) : undefined;
            return {
              file_id: entry.file.id,
              path: entry.file.name,
              replacements_count: entry.replacementsCount,
              replacement_counts: entry.replacementCounts,
              ...(entry.firstChangedLine !== undefined
                ? { first_changed_line: entry.firstChangedLine }
                : {}),
              ...(diff ? { diff: diff.text, diff_truncated: diff.truncated } : {}),
              ...(patch ? { patch: patch.text, patch_truncated: patch.truncated } : {}),
            };
          });
          return jsonResult({
            files_modified: filesModified,
            total_replacements: result.totalReplacements,
            dry_run: result.dryRun,
          });
        } catch (err) {
          return failFrom("Failed to find and replace", err);
        }
      },
    ),
  ];
}

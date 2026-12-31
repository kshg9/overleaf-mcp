import { z } from "zod";

import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { fail, failFrom, filePathArg, projectIdArg } from "./project.js";
import { truncateText } from "./truncate.js";

const EditSchema = z.object({
  old_text: z.string().min(1).describe("Unique source substring to replace."),
  new_text: z.string().describe("Replacement text."),
});

const Schema = z.object({
  project_id: projectIdArg,
  file_path: filePathArg,
  edits: z
    .array(EditSchema)
    .min(1)
    .optional()
    .describe("One or more non-overlapping replacements matched against the original snapshot."),
  old_text: z.string().min(1).optional().describe("Shorthand for a single replacement (when edits is omitted)."),
  new_text: z.string().optional().describe("Replacement text for the old_text shorthand."),
  expected_hash: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/)
    .optional()
    .describe("Recommended content_hash from the latest typst_read_file. Stale files fail without saving."),
  match_mode: z
    .enum(["exact", "fuzzy"])
    .optional()
    .describe("exact (default) matches with newline normalization; fuzzy enables Unicode quote/dash/space fallback."),
  dry_run: z.boolean().optional().describe("Validate and preview edits without saving (default: false)."),
  output: z
    .enum(["summary", "diff", "full"])
    .optional()
    .describe("summary (default): counts and new content_hash; diff: also display diff; full: also patch and metadata. dry_run defaults to diff."),
  max_diff_bytes: z
    .number()
    .int()
    .min(1)
    .max(1048576)
    .optional()
    .describe("Byte budget per diff/patch field (default: 8192)."),
});

export function editFileTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_edit_file",
      {
        title: "Edit a typst.app text file",
        description:
          "Applies targeted edits against one original file snapshot with a single save. Prefer short unique old_text anchors and expected_hash from typst_read_file. " +
          "Malformed, ambiguous or overlapping edits fail without saving. Unchanged characters and BOM are preserved.",
        inputSchema: Schema.shape,
      },
      async (ctx, args) => {
        if (args.edits && (args.old_text !== undefined || args.new_text !== undefined)) {
          return fail("Use either edits or old_text/new_text, not both.");
        }
        let edits: Array<{ oldText: string; newText: string }>;
        if (args.edits) {
          edits = args.edits.map((edit) => ({ oldText: edit.old_text, newText: edit.new_text }));
        } else {
          if (args.old_text === undefined) return fail("Provide edits, or old_text with new_text.");
          if (args.new_text === undefined) return fail("new_text is required when old_text is provided.");
          edits = [{ oldText: args.old_text, newText: args.new_text }];
        }
        try {
          const result = await ctx.editFile(args.project_id, args.file_path, edits, {
            ...(args.expected_hash !== undefined ? { expectedHash: args.expected_hash } : {}),
            ...(args.match_mode !== undefined ? { matchMode: args.match_mode } : {}),
            ...(args.dry_run !== undefined ? { dryRun: args.dry_run } : {}),
          });
          const output = args.output ?? (args.dry_run ? "diff" : "summary");
          const maxBytes = args.max_diff_bytes ?? 8192;
          const diff = output !== "summary" ? truncateText(result.diff, maxBytes) : undefined;
          const patch = output === "full" ? truncateText(result.patch, maxBytes) : undefined;
          const payload = {
            file_id: result.file.id,
            path: result.file.name,
            applied_count: result.appliedCount,
            previous_length: result.previousLength,
            updated_length: result.updatedLength,
            content_hash: result.contentHash,
            dry_run: result.dryRun,
            used_fuzzy_match: result.usedFuzzyMatch,
            ...(result.firstChangedLine !== undefined
              ? { first_changed_line: result.firstChangedLine }
              : {}),
            ...(diff ? { diff: diff.text, diff_truncated: diff.truncated } : {}),
            ...(patch ? { patch: patch.text, patch_truncated: patch.truncated } : {}),
            ...(output === "full" ? { file: result.file } : {}),
          };
          const lines = [
            `${result.dryRun ? "Previewed" : "Edited"} '${result.file.name}': ${result.appliedCount} edit(s), ` +
              `${result.previousLength} -> ${result.updatedLength} chars. content_hash: ${result.contentHash}`,
          ];
          if (diff) lines.push("", diff.text);
          if (patch) lines.push("", patch.text);
          return {
            content: [{ type: "text", text: lines.join("\n") }],
            structuredContent: payload,
          };
        } catch (err) {
          return failFrom(`Failed to edit '${args.file_path}'`, err);
        }
      },
    ),
  ];
}

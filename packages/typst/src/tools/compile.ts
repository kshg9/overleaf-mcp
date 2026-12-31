import { z } from "zod";

import type { TypstCompileDiagnostic, TypstCompileOutcome } from "../compile.js";
import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { failFrom, projectIdArg } from "./project.js";

export const MAX_RETURNED_DIAGNOSTICS = 100;
export const MAX_DISPLAYED_DIAGNOSTICS = 20;

const Schema = z.object({
  project_id: projectIdArg,
  main_file: z
    .string()
    .optional()
    .describe(
      "Optional project-relative path or file id of the entry .typ file. Defaults to the project's previewed file, then main.typ, then the first .typ file.",
    ),
});

export function diagnosticLocation(diagnostic: TypstCompileDiagnostic): string {
  const parts: string[] = [];
  if (diagnostic.file) parts.push(diagnostic.file);
  if (diagnostic.line !== undefined) parts.push(String(diagnostic.line));
  if (diagnostic.column !== undefined && diagnostic.line !== undefined) {
    parts.push(String(diagnostic.column));
  }
  return parts.length > 0 ? parts.join(":") : "(compiler)";
}

export function formatDiagnosticLines(
  diagnostics: TypstCompileDiagnostic[],
  limit = MAX_DISPLAYED_DIAGNOSTICS,
): string[] {
  const lines: string[] = [];
  for (const diagnostic of diagnostics.slice(0, limit)) {
    lines.push(
      `${diagnosticLocation(diagnostic)}: ${diagnostic.severity}: ${diagnostic.formatted || diagnostic.message}`,
    );
    for (const hint of diagnostic.hints.slice(0, 3)) {
      lines.push(`  hint: ${hint}`);
    }
  }
  if (diagnostics.length > limit) {
    lines.push(`... and ${diagnostics.length - limit} more diagnostic(s); see structuredContent.diagnostics.`);
  }
  return lines;
}

export function compileSummaryPayload(outcome: TypstCompileOutcome): {
  payload: Record<string, unknown>;
  text: string;
} {
  const returned = outcome.diagnostics.slice(0, MAX_RETURNED_DIAGNOSTICS);
  const payload: Record<string, unknown> = {
    project_id: outcome.projectId,
    main_file: outcome.mainFile,
    success: outcome.success,
    error_count: outcome.errorCount,
    warning_count: outcome.warningCount,
    files_loaded: outcome.filesLoaded,
    diagnostics: returned,
  };
  if (outcome.diagnostics.length > returned.length) {
    payload.diagnostics_truncated = true;
    payload.diagnostics_total = outcome.diagnostics.length;
  }
  if (outcome.metadata) payload.metadata = outcome.metadata;
  const headline = outcome.success
    ? outcome.warningCount > 0
      ? `Compiled '${outcome.mainFile}' with ${outcome.warningCount} warning(s), 0 errors.`
      : `Compiled '${outcome.mainFile}' cleanly: 0 errors, 0 warnings.`
    : `Compilation failed for '${outcome.mainFile}': ${outcome.errorCount} error(s), ${outcome.warningCount} warning(s).`;
  const diagnosticLines = formatDiagnosticLines(outcome.diagnostics);
  const text = [headline, ...(diagnosticLines.length > 0 ? ["", ...diagnosticLines] : [])].join("\n");
  return { payload, text };
}

export function compileTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_compile",
      {
        title: "Compile a typst.app project and return diagnostics",
        description:
          "Compiles the current typst.app project with the bundled Typst WASM compiler and returns structured " +
          "diagnostics (errors and warnings with file, line, column, message, and hints). This tool checks that " +
          "the document builds cleanly; it does NOT return or host the PDF. Use typst_render_pages to visually " +
          "inspect rendered pages, and download the final PDF from typst.app. Compile errors are returned as " +
          "normal results with success: false.",
        inputSchema: Schema.shape,
        annotations: { readOnlyHint: true },
      },
      async (ctx, args) => {
        try {
          const outcome = await ctx.compileProject(args.project_id, {
            ...(args.main_file !== undefined ? { mainFile: args.main_file } : {}),
          });
          const { payload, text } = compileSummaryPayload(outcome);
          return {
            content: [{ type: "text", text }],
            structuredContent: payload,
          };
        } catch (err) {
          return failFrom(`Failed to compile project '${args.project_id}'`, err);
        }
      },
    ),
  ];
}

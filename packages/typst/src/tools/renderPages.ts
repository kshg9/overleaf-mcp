import { z } from "zod";

import { bytesToBase64 } from "../base64.js";
import { compileSummaryPayload } from "./compile.js";
import { failFrom, projectIdArg } from "./project.js";
import { defineTypstTool, type TypstToolDefinition } from "./types.js";

const DEFAULT_PPI = 144;
const MAX_PAGES = 8;

const Schema = z.object({
  project_id: projectIdArg,
  main_file: z
    .string()
    .optional()
    .describe(
      "Optional project-relative path or file id of the entry .typ file. Defaults to the project's previewed file, then main.typ, then the first .typ file.",
    ),
  pages: z
    .string()
    .min(1)
    .optional()
    .describe("Page selector such as '1' or '1,3-5'. Defaults to '1'. At most 8 rendered pages per call."),
  ppi: z
    .number()
    .int()
    .min(72)
    .max(200)
    .optional()
    .describe(`Raster resolution in pixels per inch (default ${DEFAULT_PPI}).`),
});

export function renderPagesTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_render_pages",
      {
        title: "Render typst.app project pages as images",
        description:
          "Compiles the current typst.app project and renders the selected page(s) to PNG images returned as MCP " +
          "image content blocks, so an agent can visually check layout and appearance before the user downloads " +
          "the PDF from typst.app. Also returns compiler diagnostics; on compile errors no images are returned and " +
          "success is false. Defaults to page 1 at 144 ppi; at most 8 pages per call.",
        inputSchema: Schema.shape,
        annotations: { readOnlyHint: true },
      },
      async (ctx, args) => {
        try {
          const outcome = await ctx.renderProjectPages(args.project_id, {
            ...(args.main_file !== undefined ? { mainFile: args.main_file } : {}),
            pages: args.pages ?? "1",
            ppi: args.ppi ?? DEFAULT_PPI,
            maxPages: MAX_PAGES,
          });
          const { payload, text } = compileSummaryPayload(outcome);
          payload.ppi = outcome.ppi;
          payload.pages = outcome.pages.map((page) => ({
            page: page.page,
            byte_count: page.byteCount,
          }));
          const headline = outcome.success
            ? `Rendered ${outcome.pages.length} page(s) of '${outcome.mainFile}' at ${outcome.ppi} ppi ` +
              `(${outcome.errorCount} errors, ${outcome.warningCount} warnings).`
            : `Rendering failed for '${outcome.mainFile}': ${outcome.errorCount} error(s), ` +
              `${outcome.warningCount} warning(s); no pages returned.`;
          const detailLines = text.split("\n").slice(1);
          const content = [
            {
              type: "text" as const,
              text: [headline, ...detailLines].join("\n"),
            },
            ...outcome.pages.map((page) => ({
              type: "image" as const,
              data: bytesToBase64(page.bytes),
              mimeType: "image/png",
            })),
          ];
          return { content, structuredContent: payload };
        } catch (err) {
          return failFrom(`Failed to render pages for project '${args.project_id}'`, err);
        }
      },
    ),
  ];
}

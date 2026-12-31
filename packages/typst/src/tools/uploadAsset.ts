import { z } from "zod";

import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { errorText, fail, failFrom, jsonResult, projectIdArg } from "./project.js";

const MAX_ASSET_BYTES = 10 * 1024 * 1024;

const Schema = z.object({
  project_id: projectIdArg,
  file_name: z
    .string()
    .min(1)
    .describe("Destination path inside the project, e.g. 'figures/plot.png'."),
  base64_data: z
    .string()
    .min(1)
    .describe("Base64-encoded binary payload. A data: URI prefix is accepted."),
  convert: z
    .boolean()
    .optional()
    .describe("Whether typst.app should convert the uploaded file (default: false)."),
});

function decodeBase64(input: string): Uint8Array {
  const clean = input.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!clean) throw new Error("base64_data is empty.");
  let binary: string;
  try {
    binary = atob(clean);
  } catch {
    throw new Error("base64_data is not valid base64.");
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function uploadAssetTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_upload_asset",
      {
        title: "Upload a binary asset to typst.app",
        description:
          "Uploads or replaces a binary asset (PNG, JPG, SVG, PDF, font, etc.) in a typst.app project from base64 data.",
        inputSchema: Schema.shape,
        annotations: { destructiveHint: false },
      },
      async (ctx, args) => {
        let data: Uint8Array;
        try {
          data = decodeBase64(args.base64_data);
        } catch (err) {
          return fail(errorText(err));
        }
        if (data.byteLength > MAX_ASSET_BYTES) {
          return fail(`Asset is ${data.byteLength} bytes; the maximum is ${MAX_ASSET_BYTES} bytes.`);
        }
        try {
          const result = await ctx.uploadAsset(args.project_id, args.file_name, data, {
            ...(args.convert !== undefined ? { convert: args.convert } : {}),
          });
          return jsonResult({
            file: result.file,
            replaced: result.replaced,
            size: result.size,
          });
        } catch (err) {
          return failFrom(`Failed to upload '${args.file_name}'`, err);
        }
      },
    ),
  ];
}

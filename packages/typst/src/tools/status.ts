import { defineTypstTool, type TypstToolDefinition } from "./types.js";
import { failFrom, jsonResult } from "./project.js";

export function statusTools(): TypstToolDefinition[] {
  return [
    defineTypstTool(
      "typst_status",
      {
        title: "Typst connection status",
        description:
          "Reports whether a typst.app account is connected for this user, without contacting typst.app.",
        inputSchema: {},
        annotations: { readOnlyHint: true, idempotentHint: true },
      },
      async (ctx) => {
        try {
          const summary = await ctx.connectionSummary();
          return jsonResult({
            state: summary.state,
            ...(summary.email ? { email: summary.email } : {}),
            ...(summary.name ? { name: summary.name } : {}),
            ...(summary.typst_user_id ? { typst_user_id: summary.typst_user_id } : {}),
            ...(summary.saved_at ? { saved_at: summary.saved_at } : {}),
          });
        } catch (err) {
          return failFrom("Could not read Typst connection status", err);
        }
      },
    ),
  ];
}

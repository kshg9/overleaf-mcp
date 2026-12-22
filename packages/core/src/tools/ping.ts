// Ping: reports the overleaf-mcp version and the user's Overleaf connection
// state without contacting Overleaf.

import { SERVER_NAME, SERVER_VERSION } from "../version.js";
import { defineTool, type ToolDefinition } from "./types.js";

export function pingTools(): ToolDefinition[] {
  return [
    defineTool(
      "ping",
      {
        title: "Ping",
        description:
          "Health check. Returns 'pong', the overleaf-mcp server version, and your Overleaf connection state. Does not contact Overleaf.",
        inputSchema: {},
        annotations: { readOnlyHint: true, idempotentHint: true },
      },
      async (ctx) => {
        let state = "unknown";
        const details: Record<string, unknown> = {};
        try {
          const summary = await ctx.connectionSummary();
          state = summary.state;
          if (summary.email) details.overleaf_email = summary.email;
          if (summary.base_url) details.base_url = summary.base_url;
        } catch {
          state = "unknown";
        }
        const conn =
          state === "connected"
            ? `Overleaf connected${details.overleaf_email ? ` as ${String(details.overleaf_email)}` : ""}`
            : state === "needs_reauth"
              ? "Overleaf session expired — reconnect in the console"
              : state === "none"
                ? "no Overleaf account connected — connect in the console"
                : "Overleaf connection state unavailable";
        return {
          content: [{ type: "text", text: `pong (${SERVER_NAME} v${SERVER_VERSION}; ${conn})` }],
        };
      },
    ),
  ];
}

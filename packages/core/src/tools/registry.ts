// Single source of truth for every tool: the Worker registers this list with
// the MCP SDK and forwards calls to the per-user Durable Object, which
// executes the same definition against its SessionContext.

import { z } from "zod";

import type { SessionContext } from "../session/context.js";
import { commentsTools } from "./comments.js";
import { compileTools } from "./compile.js";
import { editFileTools } from "./editFile.js";
import { findAndReplaceTools } from "./findAndReplace.js";
import { historyTools } from "./history.js";
import { listFilesTools } from "./listFiles.js";
import { listProjectsTools } from "./listProjects.js";
import { openProjectTools } from "./openProject.js";
import { pingTools } from "./ping.js";
import { projectFilesTools } from "./projectFiles.js";
import { readFileTools } from "./readFile.js";
import { searchProjectTools } from "./searchProject.js";
import { trackChangesStateTools } from "./trackChangesState.js";
import { trackedChangesTools } from "./trackedChanges.js";
import type { ToolDefinition, ToolResponse } from "./types.js";

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  ...pingTools(),
  ...listProjectsTools(),
  ...openProjectTools(),
  ...listFilesTools(),
  ...readFileTools(),
  ...editFileTools(),
  ...findAndReplaceTools(),
  ...compileTools(),
  ...commentsTools(),
  ...trackedChangesTools(),
  ...trackChangesStateTools(),
  ...searchProjectTools(),
  ...projectFilesTools(),
  ...historyTools(),
];

const toolByName = new Map<string, ToolDefinition>(
  TOOL_DEFINITIONS.map((def) => [def.name, def]),
);

export function listToolDefinitions(): ToolDefinition[] {
  return TOOL_DEFINITIONS;
}

export function getToolDefinition(name: string): ToolDefinition | undefined {
  return toolByName.get(name);
}

export function toolNames(): string[] {
  return TOOL_DEFINITIONS.map((def) => def.name);
}

/**
 * Validate arguments and run one tool against a per-user session context.
 * Session-level errors (auth / not connected / unavailable) are allowed to
 * propagate; the Durable Object callTool wrapper turns them into explicit
 * result values for the Worker.
 */
export async function executeTool(
  ctx: SessionContext,
  name: string,
  rawArgs: unknown,
): Promise<ToolResponse> {
  const def = getToolDefinition(name);
  if (!def) {
    return {
      content: [{ type: "text", text: `Unknown tool: '${name}'.` }],
      isError: true,
    };
  }
  const parsed = z.object(def.config.inputSchema).safeParse(rawArgs ?? {});
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.length ? issue.path.join(".") : "(root)"}: ${issue.message}`)
      .join("; ");
    return {
      content: [{ type: "text", text: `Invalid arguments for '${name}': ${detail}` }],
      isError: true,
    };
  }
  ctx.beginActivity();
  try {
    return await def.handler(ctx, parsed.data as never);
  } finally {
    ctx.endActivity();
  }
}

// Single source of truth for the typst.app tool surface: the Worker registers
// these definitions and forwards calls to the user's Durable Object, which
// executes the same handler against TypstContext.

import { z } from "zod";

import type { TypstContext } from "../context.js";
import { compileTools } from "./compile.js";
import { createProjectTools } from "./createProject.js";
import { deleteFileTools } from "./deleteFile.js";
import { deleteProjectTools } from "./deleteProject.js";
import { editFileTools } from "./editFile.js";
import { findAndReplaceTools } from "./findAndReplace.js";
import { getProjectTools } from "./getProject.js";
import { grepProjectTools } from "./grepProject.js";
import { listFilesTools } from "./listFiles.js";
import { listProjectsTools } from "./listProjects.js";
import { readFileTools } from "./readFile.js";
import { renderPagesTools } from "./renderPages.js";
import { renameFileTools } from "./renameFile.js";
import { statusTools } from "./status.js";
import { uploadAssetTools } from "./uploadAsset.js";
import { writeFileTools } from "./writeFile.js";
import type { TypstToolDefinition, TypstToolResponse } from "./types.js";

export const TYPST_TOOL_DEFINITIONS: TypstToolDefinition[] = [
  ...statusTools(),
  ...listProjectsTools(),
  ...getProjectTools(),
  ...createProjectTools(),
  ...deleteProjectTools(),
  ...listFilesTools(),
  ...readFileTools(),
  ...writeFileTools(),
  ...editFileTools(),
  ...uploadAssetTools(),
  ...deleteFileTools(),
  ...renameFileTools(),
  ...grepProjectTools(),
  ...findAndReplaceTools(),
  ...compileTools(),
  ...renderPagesTools(),
];

const toolByName = new Map<string, TypstToolDefinition>(
  TYPST_TOOL_DEFINITIONS.map((def) => [def.name, def]),
);

export function listTypstToolDefinitions(): TypstToolDefinition[] {
  return TYPST_TOOL_DEFINITIONS;
}

export function getTypstToolDefinition(name: string): TypstToolDefinition | undefined {
  return toolByName.get(name);
}

export function typstToolNames(): string[] {
  return TYPST_TOOL_DEFINITIONS.map((def) => def.name);
}

/**
 * Validate arguments and run one Typst tool against a per-user TypstContext.
 * Session-level errors (auth / not connected / unavailable) propagate so the
 * Durable Object can map them to explicit result codes.
 */
export async function executeTypstTool(
  ctx: TypstContext,
  name: string,
  rawArgs: unknown,
): Promise<TypstToolResponse> {
  const def = toolByName.get(name);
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
  return await def.handler(ctx, parsed.data as never);
}

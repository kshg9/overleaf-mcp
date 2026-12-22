//
// Shared project selection for every project-scoped tool: the optional
// `project_id` argument, the read/write targeting rule (see ProjectSelector),
// and echoing which project a call acted on.

import { z } from "zod";

import { isSessionLevelError } from "../api/errors.js";
import type { SessionContext } from "../session/context.js";
import type { ActiveProject, ProjectAccess, ProjectResolution } from "../session/activeProject.js";
import type { ToolResponse } from "./types.js";

export type { ToolResponse };

export const projectIdArg = z
  .string()
  .min(8)
  .optional()
  .describe(
    "Overleaf project id from list_projects or open_project. Opens the project if it is not already active. " +
      "Pass it on every call when MCP sessions may change between calls. " +
      "Writes without it only go to the project last confirmed by open_project or by a write naming it.",
  );

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function fail(text: string): ToolResponse {
  return { content: [{ type: "text", text }], isError: true };
}

/**
 * Format an unexpected tool error as an isError response, but let connection /
 * reauth / unavailable errors propagate so the Worker can return the explicit
 * OVERLEAF_REAUTH_REQUIRED / NO_OVERLEAF_CONNECTION result.
 */
export function failFrom(prefix: string, err: unknown): ToolResponse {
  if (isSessionLevelError(err)) throw err;
  return fail(`${prefix}: ${errorText(err)}`);
}

// One socket and one doc cache serve the whole Durable Object, so a call that
// switches projects mid-flight would pull them out from under another call's
// joinDoc / applyOtUpdate (DO RPC methods can interleave at await points).
// Project-scoped calls (and open_project) therefore run one at a time.
export function withProjectLock<T>(ctx: SessionContext, fn: () => Promise<T>): Promise<T> {
  return ctx.withLock(fn);
}

/**
 * Wrap a tool handler so it runs against the resolved project. Results carry
 * `project_id` / `project_name`, and a note when the call switched projects.
 */
export function projectTool<A extends { project_id?: string }>(
  ctx: SessionContext,
  access: ProjectAccess,
  handler: (args: A, ap: ActiveProject) => Promise<ToolResponse>,
): (args: A) => Promise<ToolResponse> {
  return (args) =>
    withProjectLock(ctx, async () => {
      let resolution: ProjectResolution;
      try {
        resolution = await ctx.selector.resolve(args.project_id, access);
      } catch (err) {
        if (isSessionLevelError(err)) throw err;
        return fail(`Failed to open requested project: ${errorText(err)}`);
      }
      if (!resolution.ok) return fail(resolution.error);
      const { ap, switchedFrom } = resolution;
      const res = await handler(args, ap);
      const content = switchedFrom
        ? [
            { type: "text" as const, text: `Note: switched active project from "${switchedFrom.name}" to "${ap.name}" (${ap.projectId}).` },
            ...res.content,
          ]
        : res.content;
      return {
        ...res,
        content,
        ...(res.structuredContent && {
          structuredContent: { project_id: ap.projectId, project_name: ap.name, ...res.structuredContent },
        }),
      };
    });
}

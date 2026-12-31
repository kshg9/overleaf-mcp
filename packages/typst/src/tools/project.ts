// Shared helpers for typst_* tools: project id argument, error formatting,
// and JSON tool responses.

import { z } from "zod";

import { isTypstSessionLevelError } from "../errors.js";
import type { TypstToolResponse } from "./types.js";

export const projectIdArg = z
  .string()
  .min(1)
  .describe("The typst.app project id from typst_list_projects.");

export const filePathArg = z
  .string()
  .min(1)
  .describe("Project-relative file path/name (e.g. 'main.typ') or file id from typst_list_files.");

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function fail(text: string): TypstToolResponse {
  return { content: [{ type: "text", text }], isError: true };
}

/**
 * Format an unexpected error as an isError response, but let connection /
 * reauth / unavailable errors propagate so the Worker can map them to explicit
 * NO_TYPST_CONNECTION / TYPST_REAUTH_REQUIRED / TYPST_UNAVAILABLE codes.
 */
export function failFrom(prefix: string, err: unknown): TypstToolResponse {
  if (isTypstSessionLevelError(err)) throw err;
  return fail(`${prefix}: ${errorText(err)}`);
}

export function jsonResult(payload: Record<string, unknown>): TypstToolResponse {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

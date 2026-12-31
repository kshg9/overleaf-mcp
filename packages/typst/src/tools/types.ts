// Tool-definition shape for the Typst engine, mirroring the Overleaf core
// registry so the Worker can list and route both families from one source.

import { z } from "zod";
import type { TypstContext } from "../context.js";

export type TypstToolContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

export type TypstToolResponse = {
  content: TypstToolContent[];
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
};

export interface TypstToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface TypstToolConfig<S extends z.ZodRawShape = z.ZodRawShape> {
  title: string;
  description: string;
  inputSchema: S;
  annotations?: TypstToolAnnotations;
}

export interface TypstToolDefinition<S extends z.ZodRawShape = z.ZodRawShape> {
  name: string;
  config: TypstToolConfig<S>;
  handler: (ctx: TypstContext, args: z.infer<z.ZodObject<S>>) => Promise<TypstToolResponse>;
}

export function defineTypstTool<S extends z.ZodRawShape>(
  name: string,
  config: TypstToolConfig<S>,
  handler: (ctx: TypstContext, args: z.infer<z.ZodObject<S>>) => Promise<TypstToolResponse>,
): TypstToolDefinition {
  return { name, config, handler: handler as TypstToolDefinition["handler"] };
}

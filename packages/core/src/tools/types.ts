// Single tool-definition shape shared by the Worker (tool list/forwarding) and
// the Durable Object (execution against a per-user SessionContext).

import { z } from "zod";
import type { SessionContext } from "../session/context.js";

export type ToolResponse = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
};

export interface ToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface ToolConfig<S extends z.ZodRawShape = z.ZodRawShape> {
  title: string;
  description: string;
  inputSchema: S;
  annotations?: ToolAnnotations;
  outputSchema?: z.ZodType;
  ui?: { resourceUri: string };
}

export interface ToolDefinition<S extends z.ZodRawShape = z.ZodRawShape> {
  name: string;
  config: ToolConfig<S>;
  handler: (ctx: SessionContext, args: z.infer<z.ZodObject<S>>) => Promise<ToolResponse>;
}

export function defineTool<S extends z.ZodRawShape>(
  name: string,
  config: ToolConfig<S>,
  handler: (ctx: SessionContext, args: z.infer<z.ZodObject<S>>) => Promise<ToolResponse>,
): ToolDefinition {
  return { name, config, handler: handler as ToolDefinition["handler"] };
}

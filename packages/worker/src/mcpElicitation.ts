// Multi-round-trip URL-mode elicitation for out-of-band Overleaf reconnects
// (MCP 2026-07-28 / SEP-2322). Keeps pasted session cookies out of the chat
// while letting a capable host open the console and retry the original call.

import {
  CLIENT_CAPABILITIES_META_KEY,
  createRequestStateCodec,
  inputRequired,
  type AuthInfo,
  type McpServer,
  type ServerContext,
} from "@modelcontextprotocol/server";

type ToolInvokeRequest = { params: { name: string; arguments?: Record<string, unknown> } };

export interface ReconnectElicitation {
  supportsUrlElicitation(ctx: ServerContext): boolean;
  install(
    server: McpServer,
    connectUrl: string,
    invoke: (request: ToolInvokeRequest, ctx: ServerContext) => Promise<unknown>,
  ): void;
}

export function createReconnectElicitation(credentialKey: string): ReconnectElicitation {
  // Signed and user/method-bound because requestState round-trips through
  // the client. Domain-separated from the Overleaf credential encryption key.
  const codec = createRequestStateCodec({
    key: `mcp-request-state:${credentialKey}`,
    ttlSeconds: 900,
    bind: (ctx) =>
      `${String((ctx as ServerContext & { authInfo?: AuthInfo }).authInfo?.extra?.userId ?? "")}\0${ctx.mcpReq.method}`,
  });

  function supportsUrlElicitation(ctx: ServerContext): boolean {
    const declared = (ctx.mcpReq.envelope as Record<string, unknown> | undefined)?.[
      CLIENT_CAPABILITIES_META_KEY
    ];
    if (!declared || typeof declared !== "object") return false;
    return (declared as { elicitation?: { url?: unknown } }).elicitation?.url !== undefined;
  }

  return {
    supportsUrlElicitation,
    install(server, connectUrl, invoke) {
      const impl = server.server as unknown as {
        _requestHandlers: Map<string, (request: unknown, ctx: ServerContext) => Promise<unknown>>;
        _invokeInputRequiredCapableHandler: (
          method: string,
          handler: (request: unknown, ctx: ServerContext) => Promise<unknown>,
          request: unknown,
          ctx: ServerContext,
        ) => Promise<unknown>;
      };
      impl._requestHandlers.set("tools/call", async (request: unknown, ctx: ServerContext) => {
        const rawState = (request as { params?: { requestState?: unknown } })?.params?.requestState;
        if (typeof rawState === "string") {
          try {
            await codec.verify(rawState, ctx);
          } catch {
            return {
              content: [{ type: "text", text: "Invalid or expired requestState" }],
              isError: true,
              resultType: "complete",
            };
          }
        }
        return impl._invokeInputRequiredCapableHandler(
          "tools/call",
          async (req, reqCtx) => {
            const state = reqCtx.mcpReq.requestState<string>();
            if (state === undefined) {
              return inputRequired({
                requestState: await codec.mint(undefined, reqCtx),
                inputRequests: supportsUrlElicitation(reqCtx)
                  ? {
                      reconnect: inputRequired.elicitUrl({
                        url: connectUrl,
                        message:
                          "Connect your Overleaf account in the browser to continue. " +
                          "Your session cookie stays in the console and is never sent to this chat.",
                      }),
                    }
                  : undefined,
              });
            }
            const output = (await invoke(req as ToolInvokeRequest, reqCtx)) as Record<
              string,
              unknown
            >;
            return { ...output, resultType: "complete" };
          },
          request,
          ctx,
        );
      });
    },
  };
}

// Worker entrypoint: workers-oauth-provider gates /mcp, serves OAuth discovery,
// dynamic client registration and token endpoints, and delegates everything
// else to handleDefaultRequest (console, consent, Connect Overleaf cookie paste).
// MCP tool calls are forwarded to the per-user UserSession Durable Object.

import { env as runtimeEnvRaw } from "cloudflare:workers";
import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { McpServer, createMcpHandler, type AuthInfo } from "@modelcontextprotocol/server";
import { RESOURCE_MIME_TYPE, registerAppResource } from "@modelcontextprotocol/ext-apps/server";
import {
  SERVER_NAME,
  SERVER_VERSION,
  TOOL_DEFINITIONS,
  type ToolResponse,
} from "@overleaf-mcp/core";
import { z } from "zod";
import { cleanupExpiredRows } from "./cleanup";
import { handleDefaultRequest, handleProtectedResourceWellKnown, MCP_SCOPES } from "./router";
import { callUserTool, type ToolCallOutcome } from "./user-session-runtime";
import { createReconnectElicitation } from "./mcpElicitation";
import { COMPILE_APP_HTML } from "./compile-app-html";
import { userExists } from "./users";

// cloudflare:workers types env as Cloudflare.Env; at runtime it is our Env
// (including the OAUTH_PROVIDER helper injected by the OAuth layer).
const runtimeEnv = runtimeEnvRaw as unknown as Env;

// 10 MiB of upload_file decodes from ~13.3 MiB of base64 plus JSON envelope.
const MAX_REQUEST_BODY_BYTES = 20 * 1024 * 1024;

const CONNECT_URL = (env: Env) => `${new URL(env.MCP_RESOURCE).origin}/console/connect`;

const COMPILE_APP_URI = "ui://overleaf-mcp/compile.html";

function textToolResult(text: string, isError = false): ToolResponse {
  return isError
    ? { content: [{ type: "text", text }], isError: true }
    : { content: [{ type: "text", text }] };
}

/** Map a DO outcome to the MCP tool result, keeping session errors explicit. */
export function mapToolOutcome(outcome: ToolCallOutcome, env: Env): ToolResponse {
  if (outcome.ok) return outcome.result;
  const connectUrl = CONNECT_URL(env);
  switch (outcome.code) {
    case "NO_OVERLEAF_CONNECTION":
      return textToolResult(
        `NO_OVERLEAF_CONNECTION: ${outcome.message} Connect Overleaf at ${connectUrl} ` +
          "by pasting your session cookie, then retry.",
        true,
      );
    case "OVERLEAF_REAUTH_REQUIRED":
      return textToolResult(
        `OVERLEAF_REAUTH_REQUIRED: ${outcome.message} Reconnect Overleaf at ${connectUrl}, then retry.`,
        true,
      );
    case "OVERLEAF_UNAVAILABLE":
      return textToolResult(
        `OVERLEAF_UNAVAILABLE: ${outcome.message} This is a transport problem reaching Overleaf; retry shortly.`,
        true,
      );
    default:
      return textToolResult(outcome.message, true);
  }
}

/**
 * Builds one MCP server instance per request. Every tool registered here is
 * defined once in @overleaf-mcp/core; this factory only adapts its schema and
 * forwards the call to the user's Durable Object.
 */
export function createServer(
  { authInfo, env = runtimeEnv }: { authInfo?: AuthInfo; env?: Env } = {},
): McpServer {
  // Icons live next to the console on the Worker's origin. Clients fetch them
  // without credentials, and the spec expects icon URLs to be same-origin.
  const serverOrigin = new URL(env.MCP_RESOURCE).origin;
  const reconnect = createReconnectElicitation(env.OVERLEAF_CREDENTIAL_KEY ?? "");
  const server = new McpServer(
    {
      name: SERVER_NAME,
      title: SERVER_NAME,
      version: SERVER_VERSION,
      description: "Multi-user remote Overleaf MCP service.",
      websiteUrl: `${serverOrigin}/`,
      icons: [
        {
          src: `${serverOrigin}/icon.png`,
          mimeType: "image/png",
          sizes: ["256x256"],
        },
        {
          src: `${serverOrigin}/icon.svg`,
          mimeType: "image/svg+xml",
          sizes: ["any"],
        },
      ],
    },
    {
      instructions:
        "Use these tools to work with Overleaf projects. Connect your Overleaf account in the " +
        "console first; if a call returns NO_OVERLEAF_CONNECTION or OVERLEAF_REAUTH_REQUIRED, " +
        "either complete the browser reconnect prompt or open the console URL it includes, then retry.",
    },
  );

  // An in-chat compile/log view (MCP Apps). Purely additive: hosts without
  // the UI extension still get the same tool text and structuredContent.
  registerAppResource(
    server,
    "Compile Viewer",
    COMPILE_APP_URI,
    {
      description: "Interactive LaTeX compile log and page-label viewer for overleaf-mcp.",
      _meta: { ui: { prefersBorder: true, availableDisplayModes: ["inline", "fullscreen"] } },
    },
    async () => ({
      contents: [
        {
          uri: COMPILE_APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: COMPILE_APP_HTML,
          _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } },
        },
      ],
    }),
  );

  const userId =
    authInfo && typeof authInfo.extra?.userId === "string" ? authInfo.extra.userId : undefined;

  const runTool = async (name: string, args: Record<string, unknown>): Promise<ToolResponse> => {
    if (!userId) {
      return textToolResult("Sign in is required to use Overleaf tools.", true);
    }
    let outcome: ToolCallOutcome;
    try {
      outcome = await callUserTool(env, userId, name, args);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return textToolResult(
        `The per-user Overleaf session is temporarily unavailable (${message}). Try again shortly.`,
        true,
      );
    }
    return mapToolOutcome(outcome, env);
  };

  for (const def of TOOL_DEFINITIONS) {
    server.registerTool(
      def.name,
      {
        title: def.config.title,
        description: def.config.description,
        inputSchema: z.object(def.config.inputSchema),
        ...(def.config.outputSchema ? { outputSchema: def.config.outputSchema } : {}),
        ...(def.config.annotations ? { annotations: def.config.annotations } : {}),
        ...(def.config.ui ? { _meta: { ui: def.config.ui } } : {}),
      },
      (args) => runTool(def.name, args),
    );
  }

  const invoke = async (request: {
    params: { name: string; arguments?: Record<string, unknown> };
  }): Promise<unknown> => {
    const { name, arguments: args = {} } = request.params;
    return runTool(name, args);
  };

  reconnect.install(server, CONNECT_URL(env), invoke);
  return server;
}

// One stateless Streamable HTTP handler. It trusts the authInfo the OAuth layer
// hands it; bearer-token verification happens in workers-oauth-provider.
const mcpHandler = createMcpHandler(createServer, {
  maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
  onerror(error) {
    console.error("MCP handler error", error);
  },
});

export { UserSession } from "./user-session";

/** The verified token facts that workers-oauth-provider puts on ctx.auth. */
interface ResourceAuth {
  token: string;
  audience: string;
  scope: string[];
  expiresAt?: number;
  clientId: string;
}

const oauthProvider = new OAuthProvider<Env>({
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/oauth/token",
  clientRegistrationEndpoint: "/oauth/register",

  // Advertised in the authorization-server discovery document so stricter
  // clients know the consent scope in advance.
  scopesSupported: MCP_SCOPES,

  // Log failed client handshakes/DCR/token exchanges; the provider still
  // answers with its own RFC-compliant error response.
  onError({ status, code, internal, request }) {
    console.warn({ status, code, internal, url: request?.url });
  },

  apiRoute: "/mcp",
  apiHandler: {
    async fetch(request, env, ctx) {
      // The provider stores the users.id UUID in grant props; that is the only
      // thing the MCP side needs to find the right Durable Object.
      const auth = (ctx as ExecutionContext<UserPropsGrant> & { auth?: ResourceAuth }).auth;
      const props = (ctx as ExecutionContext<UserPropsGrant>).props;
      const userId = props && typeof props.userId === "string" ? props.userId : undefined;

      if (userId) {
        const active = await userExists(env.DB, userId);
        if (!active) {
          return new Response(
            JSON.stringify({
              error: "invalid_token",
              error_description: "Account access has been revoked.",
            }),
            {
              status: 401,
              headers: {
                "Content-Type": "application/json",
                "Cache-Control": "no-store",
              },
            },
          );
        }
      }

      const authInfo: AuthInfo | undefined = auth
        ? {
            token: auth.token,
            clientId: auth.clientId,
            scopes: auth.scope,
            ...(auth.expiresAt !== undefined ? { expiresAt: auth.expiresAt } : {}),
            resource: new URL(auth.audience),
            ...(userId ? { extra: { userId } } : {}),
          }
        : undefined;

      return mcpHandler.fetch(request, authInfo ? { authInfo } : {});
    },
  },

  defaultHandler: {
    fetch(request, env) {
      return handleDefaultRequest(request, env);
    },
  },

  // Every issued token is bound to this exact URL.
  resourceMetadata: {
    resource: runtimeEnv.MCP_RESOURCE,
    resource_name: "overleaf-mcp",
  },
  // Baseline scopes the MCP resource requires; the provider resolves this into
  // the protected resource metadata's scopes_supported and the 401 scope challenge.
  requiredScopes: MCP_SCOPES,

  // Let MCP clients identify themselves with a Client ID Metadata Document (an
  // https URL client_id) instead of a manual client ID/secret.
  clientIdMetadataDocumentEnabled: true,
});

interface UserPropsGrant {
  userId: string;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // A token minted for one origin must never be accepted on another. This
    // also turns a stale MCP_RESOURCE into a clear error instead of confusing
    // 401s from every client.
    const requestOrigin = new URL(request.url).origin;
    const resourceOrigin = new URL(env.MCP_RESOURCE).origin;
    if (requestOrigin !== resourceOrigin) {
      return Promise.resolve(
        new Response(
          `MCP_RESOURCE is ${env.MCP_RESOURCE}, but this Worker is served from ${requestOrigin}. ` +
            `Set MCP_RESOURCE in wrangler.jsonc to ${requestOrigin}/mcp and restart or deploy again.\n`,
          { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } },
        ),
      );
    }
    // The OAuth provider only answers the canonical protected-resource metadata
    // path; serve the bare RFC 9728 prefix here for clients that probe it.
    if (new URL(request.url).pathname === "/.well-known/oauth-protected-resource") {
      return Promise.resolve(handleProtectedResourceWellKnown(request, env, "overleaf-mcp"));
    }
    return oauthProvider.fetch(request, env, ctx);
  },
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    await cleanupExpiredRows(env.DB);
  },
} satisfies ExportedHandler<Env>;

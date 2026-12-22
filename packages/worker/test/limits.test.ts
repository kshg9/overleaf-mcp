// Verifies the MCP handler body limit accommodates a maximum-size upload_file
// payload (10 MiB decoded -> ~13.3 MiB base64 + JSON envelope) while rejecting
// bodies beyond the 20 MiB Worker-side cap.

import { describe, expect, it } from "vitest";
import { completeOAuth, mcpCall } from "./helpers";

describe("MCP request body limits", () => {
  it("accepts a maximum-size upload_file payload and rejects bodies over 20 MiB", async () => {
    const jar = new Map<string, string>();
    const { accessToken } = await completeOAuth(jar, {
      id: 9001,
      login: "uploader",
      email: "uploader@example.com",
    });

    // 10 MiB decoded = 13,981,016 base64 chars; slightly under the 20 MiB cap.
    const contentBase64 = "A".repeat(Math.ceil((10 * 1024 * 1024) / 3) * 4);
    const accepted = await mcpCall(accessToken, "tools/call", {
      name: "upload_file",
      arguments: {
        project_id: "aaaaaaaaaaaaaaaaaaaaaaaa",
        path: "figures/large.pdf",
        content_base64: contentBase64,
      },
    });
    expect(accepted.status, accepted.raw.slice(0, 500)).toBe(200);
    const acceptedResult = accepted.message.result as {
      content?: Array<{ text?: string }>;
      isError?: boolean;
    };
    expect(acceptedResult.isError).toBe(true);
    // Reached the tool and failed only because no Overleaf account is connected.
    expect(acceptedResult.content?.[0]?.text).toMatch(/^NO_OVERLEAF_CONNECTION:/);

    // A body over 20 MiB is rejected before reaching the tools.
    const oversized = await mcpCall(accessToken, "tools/call", {
      name: "upload_file",
      arguments: {
        project_id: "aaaaaaaaaaaaaaaaaaaaaaaa",
        path: "figures/too-big.pdf",
        content_base64: "A".repeat(21 * 1024 * 1024),
      },
    });
    expect(oversized.status).not.toBe(200);
  });
});

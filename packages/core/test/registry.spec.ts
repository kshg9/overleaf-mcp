import { describe, it, expect } from "vitest";
import {
  TOOL_DEFINITIONS,
  executeTool,
  getToolDefinition,
  toolNames,
} from "../src/tools/registry.js";
import { SessionContext, type ConnectionSummary } from "../src/session/context.js";
import { OverleafNotConnectedError } from "../src/api/errors.js";
import { MAX_UPLOAD_BYTES } from "../src/tools/projectFiles.js";

function fakeContext(summary: ConnectionSummary = { state: "none" }): SessionContext {
  return new SessionContext({
    loadIdentity: async () => null,
    persistCookie: async () => {},
    markNeedsReauth: async () => {},
    connectionSummary: async () => summary,
  });
}

describe("tool registry", () => {
  it("exposes the full tool surface exactly once", () => {
    const names = toolNames();
    expect(names).toHaveLength(33);
    expect(new Set(names).size).toBe(33);
    for (const expected of [
      "ping", "list_projects", "open_project", "list_files", "read_file",
      "edit_file", "find_and_replace", "compile", "read_log", "label_pages",
      "list_comments", "read_comment_thread", "reply_comment", "resolve_comment",
      "reopen_comment", "add_comment", "delete_comment", "edit_comment_message",
      "delete_comment_message", "list_tracked_changes", "accept_changes",
      "reject_changes", "set_track_changes", "search_project", "create_project",
      "create_doc", "create_folder", "upload_file", "rename_entity", "move_entity",
      "delete_entity", "list_history", "diff_file",
    ]) {
      expect(names).toContain(expected);
    }
  });

  it("every definition has a title, description, and inputSchema", () => {
    for (const def of TOOL_DEFINITIONS) {
      expect(def.config.title.length).toBeGreaterThan(0);
      expect(def.config.description.length).toBeGreaterThan(0);
      expect(typeof def.config.inputSchema).toBe("object");
    }
  });

  it("returns an isError result for unknown tools and invalid arguments", async () => {
    const ctx = fakeContext();
    const unknown = await executeTool(ctx, "nope", {});
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0].text).toContain("Unknown tool");

    const invalid = await executeTool(ctx, "open_project", { project_id: "short" });
    expect(invalid.isError).toBe(true);
    expect(invalid.content[0].text).toContain("Invalid arguments for 'open_project'");
  });

  it("applies schema defaults before calling the handler", async () => {
    const ctx = fakeContext({ state: "connected", email: "alice@example.com" });
    const ping = await executeTool(ctx, "ping", {});
    expect(ping.isError).toBeUndefined();
    expect(ping.content[0].text).toContain("pong");
    expect(ping.content[0].text).toContain("overleaf-mcp v0.1.0");
    expect(ping.content[0].text).toContain("connected as alice@example.com");

    const expired = await executeTool(fakeContext({ state: "needs_reauth" }), "ping", {});
    expect(expired.content[0].text).toContain("session expired");
    const none = await executeTool(fakeContext({ state: "none" }), "ping", {});
    expect(none.content[0].text).toContain("no Overleaf account connected");
  });

  it("upload_file requires content_base64 and rejects local_path-only calls", async () => {
    const def = getToolDefinition("upload_file");
    expect(def).toBeDefined();
    const ctx = fakeContext();
    const res = await executeTool(ctx, "upload_file", { project_id: "p1234567", path: "fig.png", local_path: "/etc/passwd" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("content_base64");
    expect(MAX_UPLOAD_BYTES).toBe(10 * 1024 * 1024);
  });

  it("propagates session-level errors instead of formatting them as tool errors", async () => {
    const ctx = fakeContext();
    await expect(executeTool(ctx, "list_projects", {})).rejects.toBeInstanceOf(OverleafNotConnectedError);
  });
});

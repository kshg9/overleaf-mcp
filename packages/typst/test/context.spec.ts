import { describe, expect, it } from "vitest";

import type { TypstCompileRequest, TypstCompilerBackend } from "../src/compile.js";
import { TypstContext, type TypstHooks } from "../src/context.js";
import { TypstAuthError, TypstNotConnectedError } from "../src/errors.js";
import { hashText } from "../src/read-content.js";
import { executeTypstTool, typstToolNames } from "../src/tools/registry.js";
import type { TypstToolResponse } from "../src/tools/types.js";
import { FakeTypstServer } from "./fake-typst.js";

function responseText(response: TypstToolResponse): string {
  const first = response.content[0];
  return first?.type === "text" ? first.text : "";
}

function makeContext(server: FakeTypstServer, overrides: Partial<TypstHooks> = {}) {
  const reauth: string[] = [];
  const ctx = new TypstContext({
    loadIdentity: async () => ({
      baseUrl: "https://api.typst.app",
      cookie: "__Http-typst-session=test",
      userId: "u1",
      userEmail: "ada@example.com",
    }),
    markNeedsReauth: async (reason) => {
      reauth.push(reason);
    },
    connectionSummary: async () => ({ state: "connected", email: "ada@example.com" }),
    fetch: (url, init) => server.fetch(url, init),
    clientId: "client12",
    ...overrides,
  });
  return { ctx, reauth };
}

describe("TypstContext", () => {
  it("lists projects and files through GraphQL", async () => {
    const server = new FakeTypstServer();
    const { ctx } = makeContext(server);
    const listed = await ctx.listProjects();
    expect(listed.user).toEqual({
      id: "u1",
      name: "Ada",
      email: "ada@example.com",
    });
    expect(listed.projects[0]?.id).toBe("p1");
    expect(listed.projects[0]?.access?.can_write).toBe(true);
    const project = await ctx.getProject("p1");
    expect(project.files.map((file) => file.name)).toEqual(["main.typ", "fig.png"]);
    expect(project.files[0]?.is_multiplayable).toBe(true);
    expect(project.files[1]?.is_multiplayable).toBe(false);
    expect(server.requests[0]?.headers["X-Typst-Client-Id"]).toBe("client12");
  });

  it("reads text pages and binary assets", async () => {
    const server = new FakeTypstServer();
    const { ctx } = makeContext(server);
    const text = await ctx.readFile("p1", "main.typ", { limit: 2 });
    expect(text.encoding).toBe("utf-8");
    expect(text.content).toBe("= Title\n\n");
    expect(text.totalLines).toBe(4);
    expect(text.truncated).toBe(true);
    expect(text.nextOffset).toBe(3);
    expect(text.contentHash).toBe(await hashText("= Title\n\nHello world\nSecond line\n"));
    const binary = await ctx.readFile("p1", "fig.png");
    expect(binary.encoding).toBe("base64");
    expect(binary.base64).toBe("iVBORw==");
    expect(binary.mimeType).toBe("image/png");
    expect(binary.isImage).toBe(true);
  });

  it("edits text through Yjs and enforces expected hash", async () => {
    const server = new FakeTypstServer();
    const { ctx } = makeContext(server);
    const before = await ctx.readFile("p1", "main.typ");
    const result = await ctx.editFile(
      "p1",
      "main.typ",
      [{ oldText: "Hello world", newText: "Hello Typst!" }],
      { expectedHash: before.contentHash },
    );
    expect(result.updatedLength).toBeGreaterThan(result.previousLength);
    expect(result.diff).toContain("Hello Typst!");
    expect(server.text("f1")).toBe("= Title\n\nHello Typst!\nSecond line\n");
    expect(result.contentHash).toBe(
      await hashText("= Title\n\nHello Typst!\nSecond line\n"),
    );

    const stale = await ctx.readFile("p1", "main.typ");
    await ctx.editFile("p1", "main.typ", [{ oldText: "Title", newText: "TITLE" }]);
    await expect(
      ctx.editFile("p1", "main.typ", [{ oldText: "TITLE", newText: "X" }], {
        expectedHash: stale.contentHash,
      }),
    ).rejects.toThrow(/STALE_CONTENT/);
    expect(server.text("f1")).toContain("TITLE");
  });

  it("supports dry runs, writes, uploads, rename and delete", async () => {
    const server = new FakeTypstServer();
    const { ctx } = makeContext(server);
    const dry = await ctx.editFile(
      "p1",
      "main.typ",
      [{ oldText: "Hello", newText: "Bye" }],
      { dryRun: true },
    );
    expect(dry.dryRun).toBe(true);
    expect(server.text("f1")).toContain("Hello world");

    const written = await ctx.writeFile("p1", "main.typ", "= Replaced\n");
    expect(written.created).toBe(false);
    expect(server.text("f1")).toBe("= Replaced\n");

    const created = await ctx.writeFile("p1", "new.typ", "= New\n");
    expect(created.created).toBe(true);
    expect(created.file.name).toBe("new.typ");

    const uploaded = await ctx.uploadAsset(
      "p1",
      "fig.png",
      new Uint8Array([1, 2, 3, 4]),
    );
    expect(uploaded.replaced).toBe(true);
    expect(uploaded.size).toBe(4);

    const renamed = await ctx.renameFile("p1", "new.typ", "renamed.typ");
    expect(renamed.name).toBe("renamed.typ");
    const deleted = await ctx.deleteFile("p1", "renamed.typ");
    expect(deleted.name).toBe("renamed.typ");
    expect(server.files.has(deleted.deletedId)).toBe(false);
  });

  it("searches and replaces across text files", async () => {
    const server = new FakeTypstServer();
    server.addTextFile("f3", "other.typ", "Hello other\n");
    const { ctx } = makeContext(server);
    const grep = await ctx.grepProject("p1", { pattern: "Hello", ignoreCase: false });
    expect(grep.totalMatches).toBe(2);
    expect(grep.filesSearched).toBe(2);
    expect(grep.matches.map((match) => match.file).sort()).toEqual(["main.typ", "other.typ"]);

    const replaced = await ctx.findAndReplace("p1", {
      replacements: [{ pattern: "Hello", replacement: "Hi" }],
      output: "summary",
    });
    expect(replaced.totalReplacements).toBe(2);
    expect(replaced.filesModified).toHaveLength(2);
    expect(server.text("f1")).toContain("Hi world");
    expect(server.text("f3")).toContain("Hi other");
  });

  it("maps auth rejection to TypstAuthError and persists needs_reauth once", async () => {
    const server = new FakeTypstServer();
    server.reauth = true;
    let needsReauth = false;
    const { ctx, reauth } = makeContext(server, {
      loadIdentity: async () => {
        if (needsReauth) throw new TypstAuthError("stored session needs reconnect");
        return {
          baseUrl: "https://api.typst.app",
          cookie: "__Http-typst-session=test",
          userId: "u1",
          userEmail: "ada@example.com",
        };
      },
      markNeedsReauth: async (reason) => {
        needsReauth = true;
        reauth.push(reason);
      },
    });
    await expect(ctx.listProjects()).rejects.toBeInstanceOf(TypstAuthError);
    await expect(ctx.listProjects()).rejects.toBeInstanceOf(TypstAuthError);
    expect(reauth).toHaveLength(1);
    expect(ctx.identity).toBeNull();
  });

  it("throws TypstNotConnectedError when no identity is stored", async () => {
    const server = new FakeTypstServer();
    const { ctx } = makeContext(server, { loadIdentity: async () => null });
    await expect(ctx.listProjects()).rejects.toBeInstanceOf(TypstNotConnectedError);
  });
});

describe("typst tool registry", () => {
  it("exposes the typst.* tool surface", () => {
    const names = typstToolNames();
    expect(names).toHaveLength(16);
    expect(new Set(names).size).toBe(16);
    for (const expected of [
      "typst_status",
      "typst_list_projects",
      "typst_get_project",
      "typst_create_project",
      "typst_delete_project",
      "typst_list_files",
      "typst_read_file",
      "typst_write_file",
      "typst_edit_file",
      "typst_upload_asset",
      "typst_delete_file",
      "typst_rename_file",
      "typst_grep_project",
      "typst_find_and_replace",
      "typst_compile",
      "typst_render_pages",
    ]) {
      expect(names).toContain(expected);
    }
  });

  it("executes a tool and returns validation errors as tool errors", async () => {
    const server = new FakeTypstServer();
    const { ctx } = makeContext(server);
    const listed = await executeTypstTool(ctx, "typst_list_projects", {});
    expect(listed.isError).toBeUndefined();
    expect(responseText(listed)).toContain("\"p1\"");

    const invalid = await executeTypstTool(ctx, "typst_get_project", {});
    expect(invalid.isError).toBe(true);
    expect(responseText(invalid)).toContain("Invalid arguments for 'typst_get_project'");

    const unknown = await executeTypstTool(ctx, "typst_nope", {});
    expect(unknown.isError).toBe(true);
  });
});

function fakeCompiler(
  handler: (request: TypstCompileRequest) =>
    | Awaited<ReturnType<TypstCompilerBackend["compile"]>>
    | Promise<Awaited<ReturnType<TypstCompilerBackend["compile"]>>>,
): { compiler: TypstCompilerBackend; requests: TypstCompileRequest[] } {
  const requests: TypstCompileRequest[] = [];
  const compiler: TypstCompilerBackend = {
    async compile(request) {
      requests.push(request);
      return await handler(request);
    },
  };
  return { compiler, requests };
}

describe("Typst compile tools", () => {
  it("materializes text and binary project files and normalizes diagnostics", async () => {
    const server = new FakeTypstServer();
    server.addTextFile("f3", "chapters/intro.typ", "= Intro\n");
    const { compiler, requests } = fakeCompiler(async () => ({
      diagnostics: [
        {
          message: "unknown variable: foo",
          severity: "error",
          file: "main.typ",
          line: 3,
          column: 2,
          formatted: "unknown variable: foo",
          hints: ["did you mean `bar`?"],
          trace: [],
        },
        {
          message: "unused import",
          severity: "warning",
          file: "chapters/intro.typ",
          line: 1,
          column: 1,
          formatted: "unused import",
          hints: [],
          trace: [],
        },
      ],
      metadata: { title: "Paper", author: ["Ada"], keywords: ["typst"] },
    }));
    const { ctx } = makeContext(server, { compiler });
    const result = await ctx.compileProject("p1");
    expect(result.success).toBe(false);
    expect(result.mainFile).toBe("main.typ");
    expect(result.errorCount).toBe(1);
    expect(result.warningCount).toBe(1);
    expect(result.filesLoaded).toBe(3);
    expect(result.metadata).toEqual({ title: "Paper", author: ["Ada"], keywords: ["typst"] });
    expect(result.diagnostics[0]).toMatchObject({
      file: "main.typ",
      line: 3,
      column: 2,
      severity: "error",
      hints: ["did you mean `bar`?"],
    });

    expect(requests).toHaveLength(1);
    const request = requests[0]!;
    expect(request.main).toBe("main.typ");
    expect(request.format).toBe("pdf");
    const files = new Map(request.files.map((file) => [file.path, file]));
    expect(files.get("main.typ")?.text).toBe("= Title\n\nHello world\nSecond line\n");
    expect(files.get("chapters/intro.typ")?.text).toBe("= Intro\n");
    expect([...files.get("fig.png")?.bytes ?? []]).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const tool = await executeTypstTool(ctx, "typst_compile", { project_id: "p1" });
    expect(tool.isError).toBeUndefined();
    expect(responseText(tool)).toContain("Compilation failed");
    expect(responseText(tool)).toContain("main.typ:3:2: error: unknown variable: foo");
    expect(tool.structuredContent).toMatchObject({
      success: false,
      error_count: 1,
      warning_count: 1,
      main_file: "main.typ",
      files_loaded: 3,
    });
  });

  it("supports an explicit main_file and reports clean compiles", async () => {
    const server = new FakeTypstServer();
    server.addTextFile("f3", "other.typ", "= Other\n");
    const { compiler, requests } = fakeCompiler(async () => ({ diagnostics: [] }));
    const { ctx } = makeContext(server, { compiler });
    const tool = await executeTypstTool(ctx, "typst_compile", {
      project_id: "p1",
      main_file: "other.typ",
    });
    expect(tool.isError).toBeUndefined();
    expect(tool.structuredContent).toMatchObject({
      success: true,
      error_count: 0,
      warning_count: 0,
      main_file: "other.typ",
    });
    expect(responseText(tool)).toContain("Compiled 'other.typ' cleanly");

    const missing = await executeTypstTool(ctx, "typst_compile", {
      project_id: "p1",
      main_file: "nope.typ",
    });
    expect(missing.isError).toBe(true);
    expect(responseText(missing)).toContain("not found");
    expect(requests).toHaveLength(1);
  });

  it("renders pages as image content blocks and enforces limits", async () => {
    const server = new FakeTypstServer();
    const { compiler, requests } = fakeCompiler(async (request) => {
      if (request.format === "png") {
        if (request.pages === "too-many") {
          return {
            diagnostics: [],
            pages: Array.from({ length: 9 }, (_, index) => ({
              page: index + 1,
              bytes: new Uint8Array([1, 2, 3]),
            })),
          };
        }
        return {
          diagnostics: [],
          pages: [
            { page: 1, bytes: new Uint8Array([1, 2, 3]) },
            { page: 2, bytes: new Uint8Array([4, 5]) },
          ],
        };
      }
      return { diagnostics: [] };
    });
    const { ctx } = makeContext(server, { compiler });

    const rendered = await executeTypstTool(ctx, "typst_render_pages", {
      project_id: "p1",
      pages: "1-2",
      ppi: 120,
    });
    expect(rendered.isError).toBeUndefined();
    expect(responseText(rendered)).toContain("Rendered 2 page(s) of 'main.typ' at 120 ppi");
    const images = rendered.content.filter(
      (item): item is Extract<TypstToolResponse["content"][number], { type: "image" }> =>
        item.type === "image",
    );
    expect(images).toHaveLength(2);
    expect(images[0]?.mimeType).toBe("image/png");
    expect(images[0]?.data).toBe("AQID");
    expect(images[1]?.data).toBe("BAU=");
    expect(rendered.structuredContent).toMatchObject({
      success: true,
      ppi: 120,
      pages: [
        { page: 1, byte_count: 3 },
        { page: 2, byte_count: 2 },
      ],
    });
    expect(requests[0]?.format).toBe("png");
    expect(requests[0]?.pages).toBe("1-2");
    expect(requests[0]?.ppi).toBe(120);

    const tooMany = await executeTypstTool(ctx, "typst_render_pages", {
      project_id: "p1",
      pages: "too-many",
    });
    expect(tooMany.isError).toBe(true);
    expect(responseText(tooMany)).toContain("above the limit of 8");

    const noBackend = makeContext(server);
    const unconfigured = await executeTypstTool(noBackend.ctx, "typst_render_pages", {
      project_id: "p1",
    });
    expect(unconfigured.isError).toBe(true);
    expect(responseText(unconfigured)).toContain("compile backend is not configured");
  });

  it("returns diagnostics without images when rendering fails to compile", async () => {
    const server = new FakeTypstServer();
    const { compiler } = fakeCompiler(async () => ({
      diagnostics: [
        {
          message: "unclosed delimiter",
          severity: "error",
          file: "main.typ",
          line: 3,
          column: 10,
          formatted: "unclosed delimiter",
          hints: [],
          trace: [],
        },
      ],
    }));
    const { ctx } = makeContext(server, { compiler });
    const rendered = await executeTypstTool(ctx, "typst_render_pages", { project_id: "p1" });
    expect(rendered.isError).toBeUndefined();
    expect(responseText(rendered)).toContain("no pages returned");
    expect(rendered.content.some((item) => item.type === "image")).toBe(false);
    expect(rendered.structuredContent).toMatchObject({
      success: false,
      error_count: 1,
      pages: [],
    });
  });
});

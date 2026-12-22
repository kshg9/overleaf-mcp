import { describe, it, expect } from "vitest";
import { validateCookie } from "../src/session/identity.js";
import { OverleafAuthError, OverleafUnavailableError } from "../src/api/errors.js";

const html = `
<html><head>
<meta name="ol-csrfToken" content="csrf-123">
<meta content="user-42" name="ol-user_id">
<meta name='ol-usersEmail' content='alice@example.com'>
</head></html>`;

describe("validateCookie", () => {
  it("extracts identity fields from the /project page", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const id = await validateCookie("overleaf.sid=x", {
      fetch: async (url, init) => {
        calls.push({ url, init });
        return new Response(html, { status: 200 });
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://www.overleaf.com/project");
    expect((calls[0].init?.headers as Record<string, string>).Cookie).toBe("overleaf.sid=x");
    expect(calls[0].init?.redirect).toBe("manual");
    expect(id).toEqual({
      baseUrl: "https://www.overleaf.com",
      cookie: "overleaf.sid=x",
      csrf: "csrf-123",
      userId: "user-42",
      userEmail: "alice@example.com",
    });
  });

  it("rejects a redirect to login as an auth error", async () => {
    await expect(
      validateCookie("bad", {
        fetch: async () => new Response(null, { status: 302, headers: { location: "/login?redir=%2Fproject" } }),
      }),
    ).rejects.toBeInstanceOf(OverleafAuthError);
  });

  it("rejects 401/403 and missing meta tags", async () => {
    await expect(
      validateCookie("bad", { fetch: async () => new Response("no", { status: 401 }) }),
    ).rejects.toBeInstanceOf(OverleafAuthError);
    await expect(
      validateCookie("bad", { fetch: async () => new Response("<html></html>", { status: 200 }) }),
    ).rejects.toBeInstanceOf(OverleafAuthError);
  });

  it("maps network failures to OverleafUnavailableError", async () => {
    await expect(
      validateCookie("x", {
        fetch: async () => {
          throw new TypeError("network down");
        },
      }),
    ).rejects.toBeInstanceOf(OverleafUnavailableError);
  });
});

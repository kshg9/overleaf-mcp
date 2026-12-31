import { describe, expect, it, vi } from "vitest";

import { normalizeTypstCookieInput, validateTypstCookie } from "../src/identity.js";
import { TypstAuthError, TypstUnavailableError } from "../src/errors.js";

describe("typst cookie identity", () => {
  it("normalizes the common cookie paste formats", () => {
    expect(normalizeTypstCookieInput("abc123")).toBe("__Http-typst-session=abc123");
    expect(normalizeTypstCookieInput("Cookie: __Http-typst-session=abc123; other=1")).toBe(
      "__Http-typst-session=abc123; other=1",
    );
    expect(normalizeTypstCookieInput("__Http-typst-session=abc123")).toBe(
      "__Http-typst-session=abc123",
    );
  });

  it("validates a session cookie against GraphQL and reads the user", async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        data: {
          user: {
            id: "user-1",
            name: "Ada",
            email: { address: "ada@example.com", confirmed: true },
          },
        },
      }),
    );
    const identity = await validateTypstCookie("__Http-typst-session=secret", {
      fetch,
    });
    expect(identity).toMatchObject({
      baseUrl: "https://api.typst.app",
      cookie: "__Http-typst-session=secret",
      userId: "user-1",
      userEmail: "ada@example.com",
      name: "Ada",
    });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.typst.app/v1/graphql");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Typst-Preflight"]).toBe("true");
    expect(headers["X-Typst-Client-Id"]).toMatch(/^.{8}$/);
    expect(headers.Cookie).toBe("__Http-typst-session=secret");
  });

  it("rejects cookies without a session cookie name", async () => {
    await expect(
      validateTypstCookie("other=value", { fetch: vi.fn() }),
    ).rejects.toBeInstanceOf(TypstAuthError);
  });

  it("maps 401/403 and redirects to TypstAuthError", async () => {
    await expect(
      validateTypstCookie("__Http-typst-session=expired", {
        fetch: vi.fn(async () => new Response("no", { status: 401 })),
      }),
    ).rejects.toBeInstanceOf(TypstAuthError);
    await expect(
      validateTypstCookie("__Http-typst-session=expired", {
        fetch: vi.fn(
          async () =>
            new Response(null, {
              status: 302,
              headers: { location: "https://typst.app/signin/" },
            }),
        ),
      }),
    ).rejects.toBeInstanceOf(TypstAuthError);
  });

  it("maps transport failures to TypstUnavailableError", async () => {
    await expect(
      validateTypstCookie("__Http-typst-session=abc", {
        fetch: vi.fn(async () => {
          throw new Error("network down");
        }),
      }),
    ).rejects.toBeInstanceOf(TypstUnavailableError);
  });
});

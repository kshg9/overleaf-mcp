import { describe, expect, it } from "vitest";

import { hashText, readTextContent, readTextPage } from "../src/read-content.js";

describe("bounded text reads", () => {
  it("paginates complete lines with line numbers", async () => {
    const text = "one\ntwo\nthree\nfour\n";
    const page = readTextPage(text, { offset: 2, limit: 2, lineNumbers: true });
    expect(page.content).toBe("2 | two\n3 | three\n");
    expect(page.totalLines).toBe(4);
    expect(page.startLine).toBe(2);
    expect(page.endLine).toBe(3);
    expect(page.truncated).toBe(true);
    expect(page.nextOffset).toBe(4);
    expect(page.truncatedBy).toBe("lines");
  });

  it("paginates by byte budget", () => {
    const text = "a".repeat(20) + "\n" + "b".repeat(20) + "\n";
    const page = readTextPage(text, { maxBytes: 30 });
    expect(page.content).toBe("a".repeat(20) + "\n");
    expect(page.truncated).toBe(true);
    expect(page.truncatedBy).toBe("bytes");
    expect(page.nextOffset).toBe(2);
  });

  it("returns the SHA-256 of the full raw text", async () => {
    const text = "first\nsecond\n";
    const result = await readTextContent(text, { limit: 1 });
    expect(result.content).toBe("first\n");
    expect(result.contentHash).toBe(await hashText(text));
    expect(result.contentHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("rejects invalid pagination options", () => {
    expect(() => readTextPage("x", { offset: 0 })).toThrow(/positive integer/);
    expect(() => readTextPage("x", { maxBytes: 2 * 1024 * 1024 })).toThrow(/must not exceed/);
    expect(() => readTextPage("a\nb", { offset: 5 })).toThrow(/beyond end/);
  });
});

import { describe, expect, it } from "vitest";
import { safeLocalNext } from "../src/shared/navigation";

describe("safeLocalNext", () => {
  it("allows same-origin paths with query and hash", () => {
    expect(safeLocalNext("/console", "/console")).toBe("/console");
    expect(safeLocalNext("/authorize?client_id=abc&state=1#top", "/console")).toBe(
      "/authorize?client_id=abc&state=1#top",
    );
  });

  it("rejects javascript:, protocol-relative, backslash, and control-char redirects", () => {
    expect(safeLocalNext(null, "/console")).toBe("/console");
    expect(safeLocalNext("javascript:alert(document.domain)", "/console")).toBe("/console");
    expect(safeLocalNext("https://evil.com/phish", "/console")).toBe("/console");
    expect(safeLocalNext("//evil.com", "/console")).toBe("/console");
    expect(safeLocalNext("/\\evil.com", "/console")).toBe("/console");
    expect(safeLocalNext("/\t/evil.com", "/console")).toBe("/console");
    expect(safeLocalNext("/\n/evil.com", "/console")).toBe("/console");
    expect(safeLocalNext("/\x7f/evil.com", "/console")).toBe("/console");
  });

  it("rejects paths that only become protocol-relative after normalisation", () => {
    for (const next of ["/..//evil.com", "/.//evil.com", "/%2e%2e//evil.com", "/a/..//evil.com"]) {
      expect(safeLocalNext(next, "/console")).toBe("/console");
    }
  });
});

import { describe, expect, it } from "vitest";

import { replaceBatchInContent } from "../src/search.js";

describe("search and replace", () => {
  it("expands regex captures in replacement templates", () => {
    const result = replaceBatchInContent(
      "main.typ",
      "foo bar",
      [{ pattern: "(foo) (bar)", replacement: "$2 $1", regex: true }],
      "summary",
    );
    expect(result.updatedText).toBe("bar foo");
    expect(result.replacementCount).toBe(1);
  });
});

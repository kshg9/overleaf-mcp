import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createInitialYjsUpdate, decodeYjsText, editYjsText, replaceYjsText } from "../src/yjs.js";

function merged(remote: Uint8Array, update: Uint8Array): string {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, remote);
  Y.applyUpdate(doc, update);
  const text = doc.getText("text").toString();
  doc.destroy();
  return text;
}

describe("Yjs text editing", () => {
  it("decodes and replaces text with a valid incremental update", () => {
    const remote = createInitialYjsUpdate("hello world");
    expect(decodeYjsText(remote)).toBe("hello world");
    const result = replaceYjsText(remote, "goodbye");
    expect(result.previousText).toBe("hello world");
    expect(result.updatedText).toBe("goodbye");
    expect(merged(remote, result.encodedUpdate)).toBe("goodbye");
  });

  it("applies exact edits while preserving BOM and CRLF line endings", () => {
    const original = "\uFEFFline one\r\nline two\r\nline three\r\n";
    const remote = createInitialYjsUpdate(original);
    const result = editYjsText(
      remote,
      [{ oldText: "line two", newText: "LINE 2" }],
      "main.typ",
      "exact",
    );
    expect(result.updatedText).toBe("\uFEFFline one\r\nLINE 2\r\nline three\r\n");
    expect(merged(remote, result.encodedUpdate)).toBe(result.updatedText);
  });

  it("applies multiple edits against the original snapshot", () => {
    const remote = createInitialYjsUpdate("alpha beta gamma");
    const result = editYjsText(
      remote,
      [
        { oldText: "alpha", newText: "ALPHA" },
        { oldText: "gamma", newText: "GAMMA" },
      ],
      "main.typ",
      "exact",
    );
    expect(result.updatedText).toBe("ALPHA beta GAMMA");
    expect(result.appliedCount).toBe(2);
    expect(merged(remote, result.encodedUpdate)).toBe(result.updatedText);
  });

  it("rejects stale snapshots, ambiguous matches and overlapping edits", () => {
    const remote = createInitialYjsUpdate("same same\nfoo bar");
    expect(() =>
      editYjsText(remote, [{ oldText: "same", newText: "x" }], "main.typ", "exact"),
    ).toThrow(/Found 2 occurrences/);
    expect(() =>
      editYjsText(remote, [{ oldText: "missing", newText: "x" }], "main.typ", "exact"),
    ).toThrow(/Could not find match/);
    expect(() =>
      editYjsText(
        remote,
        [
          { oldText: "foo bar", newText: "x" },
          { oldText: "foo", newText: "y" },
        ],
        "main.typ",
        "exact",
      ),
    ).toThrow();
  });

  it("supports fuzzy Unicode quote matching when requested", () => {
    const remote = createInitialYjsUpdate('say "hi" now');
    expect(() =>
      editYjsText(remote, [{ oldText: "say \u201Chi\u201D", newText: "say bye" }], "main.typ", "exact"),
    ).toThrow(/Could not find match/);
    const result = editYjsText(
      remote,
      [{ oldText: "say \u201Chi\u201D", newText: "say bye" }],
      "main.typ",
      "fuzzy",
    );
    expect(result.usedFuzzyMatch).toBe(true);
    expect(result.updatedText).toBe("say bye now");
    expect(merged(remote, result.encodedUpdate)).toBe("say bye now");
  });

  it("preserves unchanged characters as CRDT items", () => {
    const remote = createInitialYjsUpdate("prefix target suffix");
    const result = editYjsText(
      remote,
      [{ oldText: "target", newText: "changed" }],
      "main.typ",
      "exact",
    );
    const doc = new Y.Doc();
    Y.applyUpdate(doc, remote);
    const before = doc.getText("text");
    const beforeId = before._start?.id.client;
    Y.applyUpdate(doc, result.encodedUpdate);
    expect(doc.getText("text").toString()).toBe("prefix changed suffix");
    expect(doc.getText("text")._start?.id.client).toBe(beforeId);
    doc.destroy();
  });
});

// Typst text files are Yjs documents with a single Y.Text("text"). These
// helpers decode a remote update, apply edits on the CRDT (preserving
// unchanged anchors), and encode the minimal incremental update to PUT back.

import * as Y from "yjs";

import {
  applyEditsToText,
  normalizeLineEndings,
  splitBom,
  validateEdits,
  type Edit,
  type RawEdit,
} from "./edit-diff.js";

export type { Edit as TextEditOperation } from "./edit-diff.js";

export interface EditYjsResult {
  encodedUpdate: Uint8Array;
  mergedState: Uint8Array;
  previousText: string;
  updatedText: string;
  appliedCount: number;
  diff: string;
  patch: string;
  firstChangedLine?: number;
  usedFuzzyMatch: boolean;
}

function encodeDiff(doc: Y.Doc, remoteUpdate: Uint8Array): {
  encodedUpdate: Uint8Array;
  mergedState: Uint8Array;
} {
  const stateVector =
    remoteUpdate.byteLength > 0 ? Y.encodeStateVectorFromUpdate(remoteUpdate) : undefined;
  const encodedUpdate = Y.encodeStateAsUpdate(doc, stateVector);
  const mergedState = Y.encodeStateAsUpdate(doc);
  return { encodedUpdate, mergedState };
}

function docFromRemote(remoteUpdate: Uint8Array): Y.Doc {
  const doc = new Y.Doc();
  if (remoteUpdate.byteLength > 0) Y.applyUpdate(doc, remoteUpdate);
  return doc;
}

/** Decode a Yjs update from GET /v1/files/:projectId/:fileId/yjs into text. */
export function decodeYjsText(remoteUpdate: Uint8Array): string {
  const doc = docFromRemote(remoteUpdate);
  try {
    return doc.getText("text").toString();
  } finally {
    doc.destroy();
  }
}

/** Encode initial UTF-8 text as a full Yjs state update. */
export function createInitialYjsUpdate(initialText: string): Uint8Array {
  const doc = new Y.Doc();
  try {
    const ytext = doc.getText("text");
    if (initialText.length > 0) ytext.insert(0, initialText);
    return Y.encodeStateAsUpdate(doc);
  } finally {
    doc.destroy();
  }
}

function applyRawEdits(ytext: Y.Text, rawEdits: RawEdit[]): void {
  // Apply in descending offset order so earlier positions stay valid. Trim
  // unchanged prefix/suffix so those CRDT items keep their identities.
  for (const edit of [...rawEdits].sort((a, b) => b.start - a.start)) {
    const oldText = ytext.toString().slice(edit.start, edit.end);
    let prefix = 0;
    while (
      prefix < oldText.length &&
      prefix < edit.newText.length &&
      oldText[prefix] === edit.newText[prefix]
    ) {
      prefix++;
    }
    if (
      prefix > 0 &&
      /[\uD800-\uDBFF]/.test(oldText[prefix - 1]!) &&
      /[\uDC00-\uDFFF]/.test(oldText[prefix] ?? "")
    ) {
      prefix--;
    }
    let suffix = 0;
    while (
      suffix < oldText.length - prefix &&
      suffix < edit.newText.length - prefix &&
      oldText[oldText.length - 1 - suffix] === edit.newText[edit.newText.length - 1 - suffix]
    ) {
      suffix++;
    }
    if (
      suffix > 0 &&
      /[\uDC00-\uDFFF]/.test(oldText[oldText.length - suffix]!) &&
      /[\uD800-\uDBFF]/.test(oldText[oldText.length - suffix - 1] ?? "")
    ) {
      suffix--;
    }
    const removed = oldText.length - prefix - suffix;
    const inserted = edit.newText.slice(prefix, edit.newText.length - suffix);
    const at = edit.start + prefix;
    if (removed > 0) ytext.delete(at, removed);
    if (inserted.length > 0) ytext.insert(at, inserted);
  }
}

/** Replace the entire text content of a Yjs document. */
export function replaceYjsText(
  remoteUpdate: Uint8Array,
  newContent: string,
): {
  encodedUpdate: Uint8Array;
  mergedState: Uint8Array;
  previousText: string;
  updatedText: string;
} {
  const doc = docFromRemote(remoteUpdate);
  try {
    const ytext = doc.getText("text");
    const previousText = ytext.toString();
    doc.transact(() => {
      if (ytext.length > 0) ytext.delete(0, ytext.length);
      if (newContent.length > 0) ytext.insert(0, newContent);
    });
    return { ...encodeDiff(doc, remoteUpdate), previousText, updatedText: ytext.toString() };
  } finally {
    doc.destroy();
  }
}

export function editYjsText(
  remoteUpdate: Uint8Array,
  edits: Edit[],
  filePath = "file",
  matchMode: "exact" | "fuzzy" = "exact",
): EditYjsResult {
  validateEdits(edits);
  const doc = docFromRemote(remoteUpdate);
  try {
    const ytext = doc.getText("text");
    const previousText = ytext.toString();
    const applied = applyEditsToText(previousText, edits, filePath, matchMode);

    // The matching step works on the raw string; map normalized text back to
    // Yjs index positions. Raw edit offsets are already UTF-16 offsets into
    // previousText (including a leading BOM).
    doc.transact(() => {
      applyRawEdits(ytext, applied.rawEdits);
    });
    if (ytext.toString() !== applied.updatedText) {
      throw new Error("Internal edit mapping mismatch; no changes were saved.");
    }
    return {
      ...encodeDiff(doc, remoteUpdate),
      previousText,
      updatedText: applied.updatedText,
      appliedCount: edits.length,
      diff: applied.diff,
      patch: applied.patch,
      firstChangedLine: applied.firstChangedLine,
      usedFuzzyMatch: applied.usedFuzzyMatch,
    };
  } finally {
    doc.destroy();
  }
}

export { normalizeLineEndings, splitBom };

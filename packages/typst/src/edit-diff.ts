// Surgical text matching and diff helpers for typst_edit_file and
// typst_find_and_replace. Kept platform-neutral (no node:* imports).

import { createTwoFilesPatch, diffLines } from "diff";

export interface Edit {
  oldText: string;
  newText: string;
}

export interface RawEdit {
  /** Offset into the full original UTF-16 string (BOM included). */
  start: number;
  end: number;
  newText: string;
}

export interface ApplyResult {
  baseContent: string;
  newContent: string;
  updatedText: string;
  rawEdits: RawEdit[];
  firstChangedLine?: number;
  usedFuzzyMatch: boolean;
  diff: string;
  patch: string;
}

const graphemeSegmenter = new Intl.Segmenter("en", { granularity: "grapheme" });

export function splitBom(text: string): { bom: string; text: string } {
  if (text.charCodeAt(0) === 0xfeff) {
    return { bom: "\uFEFF", text: text.slice(1) };
  }
  return { bom: "", text };
}

export function detectLineEnding(content: string): "\r\n" | "\n" {
  const lf = content.indexOf("\n");
  if (lf > 0 && content[lf - 1] === "\r") return "\r\n";
  return "\n";
}

export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

export function restoreLineEndings(text: string, ending: "\r\n" | "\n"): string {
  const normalized = normalizeLineEndings(text);
  return ending === "\r\n" ? normalized.replace(/\n/g, "\r\n") : normalized;
}

function normalizeFuzzySegment(segment: string): string {
  return segment
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, "-")
    .replace(/[\u00A0\u2002-\u200A\u202F\u205F\u3000]/g, " ");
}

export function normalizeForFuzzyMatch(text: string): string {
  return normalizeLineEndings(text)
    .split("\n")
    .map((line) => {
      let out = "";
      for (const part of graphemeSegmenter.segment(line.trimEnd())) {
        out += normalizeFuzzySegment(part.segment);
      }
      return out;
    })
    .join("\n");
}

interface NormalizedView {
  text: string;
  map: number[];
}

/**
 * LF-normalize `body` and remember where each normalized index started in the
 * original string. map[normalized.length] is the original end boundary.
 */
function buildNormalizedView(body: string): NormalizedView {
  let text = "";
  const map: number[] = [];
  for (let i = 0; i < body.length; ) {
    if (body[i] === "\r" && body[i + 1] === "\n") {
      map.push(i);
      text += "\n";
      i += 2;
    } else if (body[i] === "\r") {
      map.push(i);
      text += "\n";
      i += 1;
    } else {
      map.push(i);
      text += body[i]!;
      i += 1;
    }
  }
  map.push(body.length);
  return { text, map };
}

interface FuzzyView {
  text: string;
  starts: number[];
  ends: number[];
}

function buildFuzzyView(normalized: string): FuzzyView {
  let text = "";
  const starts: number[] = [];
  const ends: number[] = [];
  const lines = normalized.split("\n");
  let lineStart = 0;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]!;
    const trimmed = line.trimEnd();
    let offset = lineStart;
    for (const part of graphemeSegmenter.segment(trimmed)) {
      const transformed = normalizeFuzzySegment(part.segment);
      for (let i = 0; i < transformed.length; i++) {
        starts.push(offset);
        ends.push(offset + part.segment.length);
      }
      text += transformed;
      offset += part.segment.length;
    }
    lineStart += line.length;
    if (li < lines.length - 1) {
      text += "\n";
      starts.push(lineStart);
      ends.push(lineStart + 1);
      lineStart += 1;
    }
  }
  return { text, starts, ends };
}

function describeOldText(oldText: string): string {
  return JSON.stringify(oldText.slice(0, 80));
}

function notFoundError(filePath: string, oldText: string): Error {
  return new Error(
    `Could not find match for oldText in ${filePath}: ${describeOldText(oldText)}`,
  );
}

function ambiguousMatchError(count: number, filePath: string, oldText: string): Error {
  return new Error(
    `Found ${count} occurrences of oldText in ${filePath} (must be unique): ` +
      describeOldText(oldText),
  );
}

export function findAllOccurrences(haystack: string, needle: string): number[] {
  if (!needle) return [];
  const out: number[] = [];
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const index = haystack.indexOf(needle, from);
    if (index < 0) break;
    out.push(index);
    from = index + 1;
  }
  return out;
}

export function validateEdits(edits: Edit[]): void {
  if (!Array.isArray(edits) || edits.length === 0) {
    throw new Error("At least one edit is required.");
  }
  for (const [index, edit] of edits.entries()) {
    if (
      !edit ||
      typeof edit.oldText !== "string" ||
      typeof edit.newText !== "string" ||
      edit.oldText.length === 0
    ) {
      throw new Error(`Edit ${index + 1} requires a non-empty oldText and a string newText.`);
    }
  }
}

interface MatchedEdit {
  start: number;
  end: number;
  newText: string;
}

function matchEdit(
  normalized: string,
  view: NormalizedView,
  edit: Edit,
  filePath: string,
  matchMode: "exact" | "fuzzy",
  ending: "\r\n" | "\n",
): { start: number; end: number; newText: string; usedFuzzy: boolean } {
  const oldNormalized = normalizeLineEndings(edit.oldText);
  const exact = findAllOccurrences(normalized, oldNormalized);
  if (exact.length === 1) {
    const startNorm = exact[0]!;
    const endNorm = startNorm + oldNormalized.length;
    return {
      start: view.map[startNorm]!,
      end: view.map[endNorm]!,
      newText: restoreLineEndings(edit.newText, ending),
      usedFuzzy: false,
    };
  }
  if (exact.length > 1) {
    throw ambiguousMatchError(exact.length, filePath, edit.oldText);
  }
  if (matchMode !== "fuzzy") {
    throw notFoundError(filePath, edit.oldText);
  }

  const fuzzyView = buildFuzzyView(normalized);
  const fuzzyOld = normalizeForFuzzyMatch(edit.oldText);
  const occurrences = findAllOccurrences(fuzzyView.text, fuzzyOld);
  if (occurrences.length === 0) {
    throw notFoundError(filePath, edit.oldText);
  }
  if (occurrences.length > 1) {
    throw ambiguousMatchError(occurrences.length, filePath, edit.oldText);
  }
  const fuzzyIndex = occurrences[0]!;
  const last = fuzzyIndex + fuzzyOld.length - 1;
  // Refuse matches that start or end inside an expanded Unicode grapheme.
  if (
    fuzzyOld.length === 0 ||
    (fuzzyIndex > 0 && fuzzyView.starts[fuzzyIndex] === fuzzyView.starts[fuzzyIndex - 1]) ||
    (last + 1 < fuzzyView.ends.length && fuzzyView.ends[last] === fuzzyView.ends[last + 1])
  ) {
    throw new Error(
      `Could not find an unambiguous match for oldText in ${filePath}: ` +
        describeOldText(edit.oldText),
    );
  }
  const startNorm = fuzzyView.starts[fuzzyIndex]!;
  const endNorm = fuzzyView.ends[last]!;
  return {
    start: view.map[startNorm]!,
    end: view.map[endNorm]!,
    newText: restoreLineEndings(edit.newText, ending),
    usedFuzzy: true,
  };
}

export function generateUnifiedPatch(
  path: string,
  oldContent: string,
  newContent: string,
  contextLines = 4,
): string {
  return createTwoFilesPatch(path, path, oldContent, newContent, undefined, undefined, {
    context: contextLines,
  });
}

export function generateDiffString(
  oldContent: string,
  newContent: string,
  contextLines = 4,
): { diff: string; firstChangedLine?: number } {
  const parts = diffLines(oldContent, newContent);
  const oldLines = oldContent.split("\n");
  const newLines = newContent.split("\n");
  const width = String(Math.max(oldLines.length, newLines.length)).length;
  const output: string[] = [];
  let oldLine = 1;
  let newLine = 1;
  let lastWasChange = false;
  let firstChangedLine: number | undefined;

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    const raw = part.value.split("\n");
    if (raw[raw.length - 1] === "") raw.pop();
    if (part.added || part.removed) {
      if (firstChangedLine === undefined) firstChangedLine = newLine;
      for (const line of raw) {
        if (part.added) {
          output.push(`+${String(newLine).padStart(width, " ")} ${line}`);
          newLine++;
        } else {
          output.push(`-${String(oldLine).padStart(width, " ")} ${line}`);
          oldLine++;
        }
      }
      lastWasChange = true;
      continue;
    }
    const nextIsChange =
      i < parts.length - 1 && (Boolean(parts[i + 1]!.added) || Boolean(parts[i + 1]!.removed));
    if (lastWasChange && nextIsChange && raw.length <= contextLines * 2) {
      for (const line of raw) {
        output.push(` ${String(oldLine).padStart(width, " ")} ${line}`);
        oldLine++;
        newLine++;
      }
    } else if (lastWasChange || nextIsChange) {
      const lead = lastWasChange ? raw.slice(0, contextLines) : [];
      const trail = nextIsChange ? raw.slice(Math.max(lead.length, raw.length - contextLines)) : [];
      const skipped = raw.length - lead.length - trail.length;
      for (const line of lead) {
        output.push(` ${String(oldLine).padStart(width, " ")} ${line}`);
        oldLine++;
        newLine++;
      }
      if (skipped > 0) {
        output.push(` ${"".padStart(width, " ")} ...`);
        oldLine += skipped;
        newLine += skipped;
      }
      for (const line of trail) {
        output.push(` ${String(oldLine).padStart(width, " ")} ${line}`);
        oldLine++;
        newLine++;
      }
    } else {
      oldLine += raw.length;
      newLine += raw.length;
    }
    lastWasChange = false;
  }
  return { diff: output.join("\n"), firstChangedLine };
}

export function applyEditsToText(
  originalText: string,
  edits: Edit[],
  filePath: string,
  matchMode: "exact" | "fuzzy" = "exact",
): ApplyResult {
  validateEdits(edits);
  const { bom, text: body } = splitBom(originalText);
  const ending = detectLineEnding(body);
  const { text: normalized, map } = buildNormalizedView(body);
  const view: NormalizedView = { text: normalized, map };

  let usedFuzzyMatch = false;
  const matched: MatchedEdit[] = [];
  for (const edit of edits) {
    const match = matchEdit(normalized, view, edit, filePath, matchMode, ending);
    usedFuzzyMatch ||= match.usedFuzzy;
    matched.push({ start: match.start, end: match.end, newText: match.newText });
  }
  matched.sort((a, b) => a.start - b.start);
  for (let i = 1; i < matched.length; i++) {
    const prev = matched[i - 1]!;
    const curr = matched[i]!;
    if (prev.end > curr.start) {
      throw new Error(`Edits overlap in ${filePath}. Merge overlapping changes into a single edit.`);
    }
  }

  let updatedBody = body;
  for (const edit of [...matched].sort((a, b) => b.start - a.start)) {
    updatedBody = updatedBody.slice(0, edit.start) + edit.newText + updatedBody.slice(edit.end);
  }
  if (updatedBody === body) {
    throw new Error(`No changes made to ${filePath}: newText equals oldText.`);
  }
  const updatedText = bom + updatedBody;
  const rawEdits: RawEdit[] = matched.map((edit) => ({
    start: edit.start + bom.length,
    end: edit.end + bom.length,
    newText: edit.newText,
  }));
  const diffResult = generateDiffString(body, updatedBody);
  return {
    baseContent: body,
    newContent: updatedBody,
    updatedText,
    rawEdits,
    firstChangedLine: diffResult.firstChangedLine,
    usedFuzzyMatch,
    diff: diffResult.diff,
    patch: generateUnifiedPatch(filePath, body, updatedBody),
  };
}

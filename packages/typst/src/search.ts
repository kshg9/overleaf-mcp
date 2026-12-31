// Project-wide text search and literal/regex replacement helpers.

import { generateDiffString, generateUnifiedPatch } from "./edit-diff.js";

export function matchGlob(path: string, pattern: string): boolean {
  if (!pattern || pattern === "*" || pattern === "**" || pattern === "**/*") return true;
  const normalized = path.replace(/^\/+/, "");
  const fileName = normalized.split("/").pop() ?? normalized;
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, ".*")
    .replace(/(?<!\.)\*/g, "[^/]*")
    .replace(/\?/g, ".");
  const regex = new RegExp(`^${escaped}$`, "i");
  return regex.test(normalized) || regex.test(fileName);
}

export interface SearchContentOptions {
  pattern: string;
  literal?: boolean;
  ignoreCase?: boolean;
  context?: number;
  limit?: number;
}

export interface GrepMatch {
  file: string;
  line: number;
  text: string;
  context_before?: string[];
  context_after?: string[];
}

function buildSearchRegex(pattern: string, options: { literal?: boolean; ignoreCase?: boolean }): RegExp {
  if (options.literal) {
    return new RegExp(escapeRegex(pattern), options.ignoreCase ? "i" : "");
  }
  try {
    return new RegExp(pattern, options.ignoreCase ? "i" : "");
  } catch {
    return new RegExp(escapeRegex(pattern), options.ignoreCase ? "i" : "");
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function searchInContent(
  filePath: string,
  content: string,
  options: SearchContentOptions,
): { matches: GrepMatch[]; totalMatches: number } {
  const lines = content.split("\n");
  const matches: GrepMatch[] = [];
  const limit = options.limit ?? 100;
  const context = Math.max(0, options.context ?? 0);
  const regex = buildSearchRegex(options.pattern, options);
  let totalMatches = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!regex.test(line)) continue;
    totalMatches++;
    if (matches.length >= limit) continue;
    const match: GrepMatch = { file: filePath, line: i + 1, text: line };
    if (context > 0) {
      match.context_before = lines.slice(Math.max(0, i - context), i);
      match.context_after = lines.slice(i + 1, Math.min(lines.length, i + 1 + context));
    }
    matches.push(match);
  }
  return { matches, totalMatches };
}

export interface ReplacementRule {
  pattern: string;
  replacement: string;
  regex?: boolean;
  ignoreCase?: boolean;
  limit?: number;
}

export type ReplacementOutput = "summary" | "diff" | "full";

export interface ReplacementRequest {
  pattern?: string;
  replacement?: string;
  regex?: boolean;
  ignoreCase?: boolean;
  limit?: number;
  replacements?: ReplacementRule[];
  output?: ReplacementOutput;
}

/** Validate the entire request before any project files are mutated. */
export function resolveReplacementRules(options: ReplacementRequest): ReplacementRule[] {
  const hasSingle = options.pattern !== undefined || options.replacement !== undefined;
  if (options.replacements !== undefined && hasSingle) {
    throw new Error("Use either replacements or pattern/replacement, not both.");
  }
  if (options.output !== undefined && !["summary", "diff", "full"].includes(options.output)) {
    throw new Error("output must be summary, diff, or full.");
  }
  if (
    options.replacements !== undefined &&
    (options.regex !== undefined || options.ignoreCase !== undefined || options.limit !== undefined)
  ) {
    throw new Error("For batch replacements, set regex, ignore_case, and limit on each rule.");
  }
  const rules = options.replacements ?? [
    {
      pattern: options.pattern ?? "",
      replacement: options.replacement ?? "",
      regex: options.regex,
      ignoreCase: options.ignoreCase,
      limit: options.limit,
    },
  ];
  if (!Array.isArray(rules) || rules.length === 0) {
    throw new Error("replacements must be a non-empty array.");
  }
  for (const [index, rule] of rules.entries()) {
    if (
      !rule ||
      typeof rule.pattern !== "string" ||
      rule.pattern.length === 0 ||
      typeof rule.replacement !== "string"
    ) {
      throw new Error(`Replacement ${index + 1} requires a non-empty pattern and a string replacement.`);
    }
    for (const key of ["regex", "ignoreCase"] as const) {
      if (rule[key] !== undefined && typeof rule[key] !== "boolean") {
        throw new Error(`Replacement ${index + 1}: ${key} must be a boolean.`);
      }
    }
    if (rule.limit !== undefined && (!Number.isInteger(rule.limit) || rule.limit < 0)) {
      throw new Error(`Replacement ${index + 1}: limit must be a non-negative integer.`);
    }
    if (rule.regex) {
      try {
        new RegExp(rule.pattern, rule.ignoreCase ? "gi" : "g");
      } catch {
        throw new Error(`Replacement ${index + 1} has an invalid regular expression.`);
      }
    }
  }
  return rules;
}

function expandReplacement(
  template: string,
  match: string,
  captures: string[],
  groups: Record<string, string | undefined> | undefined,
  input: string,
  offset: number,
): string {
  return template.replace(/\$(\$|&|`|'|\d{1,2}|<[^>]*>)/g, (token, key: string) => {
    if (key === "$") return "$";
    if (key === "&") return match;
    if (key === "`") return input.slice(0, offset);
    if (key === "'") return input.slice(offset + match.length);
    if (key.startsWith("<")) return groups ? (groups[key.slice(1, -1)] ?? "") : token;
    const index = Number(key);
    if (index > 0 && index <= captures.length) return captures[index - 1] ?? "";
    const first = Number(key[0]);
    if (key.length === 2 && first > 0 && first <= captures.length) {
      return (captures[first - 1] ?? "") + key[1];
    }
    return token;
  });
}

export interface ReplaceBatchResult {
  updatedText: string;
  replacementCount: number;
  replacementCounts: number[];
  diff?: string;
  patch?: string;
  firstChangedLine?: number;
}

/** Rules run in order on the result of the previous rule. */
export function replaceBatchInContent(
  filePath: string,
  content: string,
  rules: ReplacementRule[],
  output: ReplacementOutput = "full",
): ReplaceBatchResult {
  resolveReplacementRules({ replacements: rules, output });
  let updatedText = content;
  const replacementCounts: number[] = [];
  for (const rule of rules) {
    const flags = rule.ignoreCase ? "gi" : "g";
    const searchRegex = rule.regex
      ? new RegExp(rule.pattern, flags)
      : new RegExp(escapeRegex(rule.pattern), flags);
    let count = 0;
    updatedText = updatedText.replace(searchRegex, (...args: unknown[]) => {
      const match = args[0] as string;
      if (rule.limit !== undefined && count >= rule.limit) return match;
      count++;
      if (!rule.regex) return rule.replacement;
      const hasGroups = typeof args[args.length - 1] === "object";
      const groups = hasGroups
        ? (args[args.length - 1] as Record<string, string | undefined>)
        : undefined;
      const input = args[args.length - (hasGroups ? 2 : 1)] as string;
      const offset = args[args.length - (hasGroups ? 3 : 2)] as number;
      const captures = args.slice(1, hasGroups ? -3 : -2) as string[];
      return expandReplacement(rule.replacement, match, captures, groups, input, offset);
    });
    replacementCounts.push(count);
  }
  const diffResult = generateDiffString(content, updatedText);
  return {
    updatedText,
    replacementCount: replacementCounts.reduce((sum, count) => sum + count, 0),
    replacementCounts,
    ...(output !== "summary" ? { diff: diffResult.diff } : {}),
    ...(output === "full"
      ? { patch: generateUnifiedPatch(filePath, content, updatedText) }
      : {}),
    firstChangedLine: diffResult.firstChangedLine,
  };
}

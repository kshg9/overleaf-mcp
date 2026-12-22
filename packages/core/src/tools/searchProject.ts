//
// Project-wide search, like Overleaf's "Search in project" (Ctrl+Shift+F).
// Each doc is loaded through the same joinDoc cache as read_file, so a search
// also primes the stale-read baseline for a following edit.

import { z } from "zod";

import { isSessionLevelError } from "../api/errors.js";
import { fail, projectIdArg, projectTool } from "./project.js";
import { defineTool, type ToolDefinition } from "./types.js";

const Schema = z.object({
  project_id: projectIdArg,
  query: z.string().min(1).describe("Text to search for, or a JavaScript regular expression if `regex` is true."),
  regex: z.boolean().default(false).describe("Treat `query` as a regular expression (JavaScript syntax, matched per line)."),
  case_sensitive: z.boolean().default(false).describe("Match case exactly (default: false)."),
  path_contains: z.string().optional().describe("Only search docs whose path contains this substring, e.g. 'sec/'."),
  include_comment_lines: z
    .boolean()
    .default(true)
    .describe("Include matches on lines that are entirely LaTeX comments (starting with %). Default: true."),
  max_results: z.number().int().min(1).max(2000).default(200).describe("Stop after this many matches (default: 200)."),
});

export interface SearchHit {
  line: number;
  col: number;
  text: string;
}

export function buildMatcher(query: string, regex: boolean, caseSensitive: boolean): RegExp {
  const source = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(source, caseSensitive ? "g" : "gi");
}

export function searchText(text: string, re: RegExp, includeCommentLines: boolean, limit: number): SearchHit[] {
  const hits: SearchHit[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length && hits.length < limit; i++) {
    const line = lines[i];
    if (!includeCommentLines && /^\s*%/.test(line)) continue;
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line)) !== null && hits.length < limit) {
      hits.push({ line: i + 1, col: m.index + 1, text: line.length > 300 ? line.slice(0, 300) + "…" : line });
      if (m[0].length === 0) re.lastIndex++;
    }
  }
  return hits;
}

export function searchProjectTools(): ToolDefinition[] {
  return [
    defineTool(
      "search_project",
      {
        title: "Search all docs in the project",
        description:
          "Searches every text doc in the project (like Overleaf's 'Search in project') and returns matches with path, line and column. " +
          "Use it to find where a term, label, citation key or phrase appears before editing.",
        inputSchema: Schema.shape,
        annotations: { readOnlyHint: true },
      },
      async (ctx, args) =>
        projectTool<z.infer<typeof Schema>>(ctx, "read", async (a, ap) => {
          let re: RegExp;
          try {
            re = buildMatcher(a.query, a.regex, a.case_sensitive);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            return fail(`Invalid regular expression: ${msg}`);
          }
          const needle = a.path_contains?.toLowerCase();
          const docs = ap.entities.filter((e) => e.kind === "doc" && (!needle || e.path.toLowerCase().includes(needle)));
          const results: Array<{ path: string } & SearchHit> = [];
          let docsSearched = 0;
          try {
            for (const doc of docs) {
              if (results.length >= a.max_results) break;
              const cached = await ctx.ensureDocLoaded(doc.id);
              docsSearched++;
              for (const hit of searchText(cached.text, re, a.include_comment_lines, a.max_results - results.length)) {
                results.push({ path: doc.path, ...hit });
              }
            }
          } catch (err) {
            if (isSessionLevelError(err)) throw err;
            const msg = err instanceof Error ? err.message : String(err);
            return fail(`Search failed after ${docsSearched} docs: ${msg}`);
          }
          const truncated = results.length >= a.max_results;
          const lines = results.map((r) => `${r.path}:${r.line}:${r.col}: ${r.text.trim()}`);
          return {
            content: [
              {
                type: "text",
                text:
                  `${results.length} match(es) in ${docsSearched} doc(s)${truncated ? " (truncated, raise max_results)" : ""}.` +
                  (lines.length ? `\n${lines.join("\n")}` : ""),
              },
            ],
            structuredContent: { count: results.length, truncated, docs_searched: docsSearched, results },
          };
        })(args),
    ),
  ];
}

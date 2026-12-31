// Runtime-agnostic compile types and diagnostics normalization. The Typst
// WASM engine itself lives in the Worker so this package stays usable in any
// runtime (and in unit tests with a fake backend).

export interface TypstCompileFile {
  path: string;
  text?: string;
  bytes?: Uint8Array;
}

export interface TypstCompileBackendDiagnostic {
  message: string;
  severity: string;
  file?: string | null;
  line?: number | null;
  column?: number | null;
  start?: number | null;
  end?: number | null;
  formatted?: string | null;
  hints?: string[] | null;
  trace?: string[] | null;
}

export interface TypstCompileMetadata {
  title?: string;
  description?: string;
  author: string[];
  keywords: string[];
}

export interface TypstCompileBackendPage {
  page: number;
  bytes: Uint8Array;
}

export interface TypstCompileBackendResult {
  diagnostics: TypstCompileBackendDiagnostic[];
  metadata?: TypstCompileMetadata | null;
  pages?: TypstCompileBackendPage[];
}

export interface TypstCompileRequest {
  files: TypstCompileFile[];
  main: string;
  format: "pdf" | "png";
  pages?: string;
  ppi?: number;
  inputs?: Record<string, string>;
}

/**
 * Compiler engine boundary. The Worker provides a typst-wasm implementation;
 * tests inject a fake one. Implementations should return error diagnostics as
 * data instead of throwing for ordinary Typst compile failures.
 */
export interface TypstCompilerBackend {
  compile(request: TypstCompileRequest): Promise<TypstCompileBackendResult>;
}

export interface TypstCompileDiagnostic {
  file?: string;
  line?: number;
  column?: number;
  severity: "error" | "warning";
  message: string;
  formatted: string;
  hints: string[];
  trace: string[];
}

export interface TypstCompileOutcome {
  projectId: string;
  mainFile: string;
  success: boolean;
  errorCount: number;
  warningCount: number;
  diagnostics: TypstCompileDiagnostic[];
  metadata?: TypstCompileMetadata;
  filesLoaded: number;
}

export interface TypstRenderPagesOutcome extends TypstCompileOutcome {
  ppi: number;
  pages: Array<{ page: number; bytes: Uint8Array; byteCount: number }>;
}

export function normalizeCompileDiagnostics(
  raw: TypstCompileBackendDiagnostic[] | null | undefined,
): TypstCompileDiagnostic[] {
  if (!raw || raw.length === 0) return [];
  return raw.map((item) => {
    const message = typeof item.message === "string" ? item.message : String(item.message ?? "");
    const formatted =
      typeof item.formatted === "string" && item.formatted.trim().length > 0
        ? item.formatted
        : message;
    const severity: "error" | "warning" = item.severity === "warning" ? "warning" : "error";
    return {
      ...(typeof item.file === "string" && item.file.length > 0 ? { file: item.file } : {}),
      ...(typeof item.line === "number" ? { line: item.line } : {}),
      ...(typeof item.column === "number" ? { column: item.column } : {}),
      severity,
      message,
      formatted,
      hints: Array.isArray(item.hints)
        ? item.hints.filter((hint): hint is string => typeof hint === "string")
        : [],
      trace: Array.isArray(item.trace)
        ? item.trace.filter((line): line is string => typeof line === "string")
        : [],
    };
  });
}

export function normalizeCompileMetadata(
  raw: TypstCompileBackendResult["metadata"],
): TypstCompileMetadata | undefined {
  if (!raw) return undefined;
  const author = Array.isArray(raw.author)
    ? raw.author.filter((entry): entry is string => typeof entry === "string")
    : [];
  const keywords = Array.isArray(raw.keywords)
    ? raw.keywords.filter((entry): entry is string => typeof entry === "string")
    : [];
  const metadata: TypstCompileMetadata = { author, keywords };
  if (typeof raw.title === "string" && raw.title.length > 0) metadata.title = raw.title;
  if (typeof raw.description === "string" && raw.description.length > 0) {
    metadata.description = raw.description;
  }
  return metadata;
}

export function countCompileDiagnostics(diagnostics: TypstCompileDiagnostic[]): {
  errors: number;
  warnings: number;
} {
  let errors = 0;
  let warnings = 0;
  for (const diagnostic of diagnostics) {
    if (diagnostic.severity === "error") errors++;
    else warnings++;
  }
  return { errors, warnings };
}

// Bounded line/byte pagination for typst_read_file. Platform-neutral (Web
// Crypto + TextEncoder) so it runs in a Worker.

const encoder = new TextEncoder();

export interface ReadTextOptions {
  offset?: number;
  limit?: number;
  lineNumbers?: boolean;
  maxBytes?: number;
}

export interface ReadTextPage {
  content: string;
  totalLines: number;
  startLine: number;
  endLine: number;
  truncated: boolean;
  nextOffset?: number;
  truncatedBy?: "lines" | "bytes";
}

export interface ReadTextResult extends ReadTextPage {
  contentHash: string;
}

export async function hashText(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function utf8ByteLength(text: string): number {
  return encoder.encode(text).length;
}

export function validateReadOptions(options: ReadTextOptions): void {
  for (const key of ["offset", "limit", "maxBytes"] as const) {
    const value = options[key];
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 1)) {
      throw new Error(`${key} must be a positive integer.`);
    }
  }
  if (options.maxBytes !== undefined && options.maxBytes > 1024 * 1024) {
    throw new Error("max_bytes must not exceed 1048576 (1 MiB). Read smaller ranges.");
  }
  if (options.lineNumbers !== undefined && typeof options.lineNumbers !== "boolean") {
    throw new Error("line_numbers must be a boolean.");
  }
}

/** Return only complete source lines, with pagination metadata. */
export function readTextPage(text: string, options: ReadTextOptions = {}): ReadTextPage {
  validateReadOptions(options);
  const lines = text.match(/[^\n]*\n|[^\n]+/g) ?? [];
  const totalLines = lines.length;
  const offset = options.offset ?? 1;
  if (offset > Math.max(1, totalLines)) {
    throw new Error(`Offset ${offset} is beyond end of file (${totalLines} lines total).`);
  }
  const maxLines = options.limit ?? 200;
  const maxBytes = options.maxBytes ?? 16 * 1024;
  const selected: string[] = [];
  let bytes = 0;
  let truncatedBy: "lines" | "bytes" = "lines";
  const stop = Math.min(totalLines, offset - 1 + maxLines);
  const width = String(stop).length;
  for (let index = offset - 1; index < stop; index++) {
    const line = lines[index]!;
    const rendered = options.lineNumbers
      ? `${String(index + 1).padStart(width, " ")} | ${line}`
      : line;
    const lineBytes = utf8ByteLength(rendered);
    if (bytes + lineBytes > maxBytes) {
      if (selected.length === 0) {
        throw new Error(
          `Line ${offset} needs ${lineBytes} bytes. Increase max_bytes (up to 1048576) or read another line.`,
        );
      }
      truncatedBy = "bytes";
      break;
    }
    selected.push(rendered);
    bytes += lineBytes;
  }
  const endLine = offset - 1 + selected.length;
  const truncated = endLine < totalLines;
  return {
    content: selected.join(""),
    totalLines,
    startLine: offset,
    endLine,
    truncated,
    ...(truncated ? { nextOffset: endLine + 1, truncatedBy } : {}),
  };
}

/** Paginate text and compute the SHA-256 of the full raw text. */
export async function readTextContent(
  text: string,
  options: ReadTextOptions = {},
): Promise<ReadTextResult> {
  const page = readTextPage(text, options);
  return { ...page, contentHash: await hashText(text) };
}

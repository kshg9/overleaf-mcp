// Byte/line bounded truncation for diffs, patches and search output.

const encoder = new TextEncoder();

export interface TruncatedText {
  text: string;
  truncated: boolean;
}

export function truncateText(text: string, maxBytes = 8192, maxLines = 100): TruncatedText {
  const lines = text.split("\n");
  let byLines = lines;
  let truncated = false;
  if (lines.length > maxLines) {
    byLines = lines.slice(0, maxLines);
    truncated = true;
  }
  let output = byLines.join("\n");
  const bytes = encoder.encode(output);
  if (bytes.length > maxBytes) {
    // Slice UTF-8 bytes, then decode with a replacement-safe decoder so we do
    // not split mid-codepoint.
    const slice = bytes.subarray(0, Math.max(0, maxBytes));
    output = new TextDecoder().decode(slice);
    truncated = true;
  }
  if (truncated) {
    output += "\n... (truncated)";
  }
  return { text: output, truncated };
}

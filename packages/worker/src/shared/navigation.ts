// Local redirect sanitization shared by the Worker and the SolidJS client.
// Only allow single-slash local paths; reject protocol-relative, backslash,
// control-character and oversized values.

export function safeLocalNext(next: string | null | undefined, fallback: string): string {
  if (!next || next.length > 2000) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(next)) return fallback;
  try {
    const base = "https://overleaf-mcp.invalid";
    const parsed = new URL(next, base);
    if (parsed.origin !== base || parsed.pathname.startsWith("//")) return fallback;
    return next;
  } catch {
    return fallback;
  }
}

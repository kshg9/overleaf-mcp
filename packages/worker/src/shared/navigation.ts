// Local redirect sanitization shared by the Worker and the SolidJS client.
// Only allow single-slash local paths; reject protocol-relative, backslash,
// control-character and oversized values.

export function safeLocalNext(next: string | null | undefined, fallback: string): string {
  if (!next || next.length > 2000) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  if (/[\u0000-\u001f]/.test(next)) return fallback;
  return next;
}

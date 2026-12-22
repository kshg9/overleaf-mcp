// Platform-neutral byte/base64 helpers so the core runs in Workers and Node.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function utf8ByteLength(text: string): number {
  return encoder.encode(text).length;
}

export function decodeUtf8(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

/** Convert a JS string whose code units are bytes (0..255, e.g. JSON text from latin1) to UTF-8 text. */
export function latin1ToUtf8(text: string): string {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
  return decoder.decode(bytes);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export class Base64Error extends Error {}

export function base64ToBytes(input: string): Uint8Array {
  const clean = input.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) {
    throw new Base64Error("content_base64 is not valid base64.");
  }
  const padIndex = clean.indexOf("=");
  const body = padIndex >= 0 ? clean.slice(0, padIndex) : clean;
  if (padIndex >= 0 && (clean.length % 4 !== 0 || clean.length - padIndex > 2)) {
    throw new Base64Error("content_base64 is not valid base64.");
  }
  if (body.length % 4 === 1) {
    throw new Base64Error("content_base64 is not valid base64.");
  }
  const padded = body + "=".repeat((4 - (body.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new Base64Error("content_base64 is not valid base64.");
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

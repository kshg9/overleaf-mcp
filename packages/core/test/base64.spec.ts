import { describe, it, expect } from "vitest";
import { Base64Error, base64ToBytes, bytesToBase64, decodeUtf8, latin1ToUtf8, utf8ByteLength } from "../src/util/base64.js";

describe("base64 helpers", () => {
  it("round-trips arbitrary bytes", () => {
    const bytes = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });

  it("round-trips UTF-8 text and reports byte length", () => {
    const text = "héllo — 世界";
    const b64 = bytesToBase64(new TextEncoder().encode(text));
    expect(decodeUtf8(base64ToBytes(b64))).toBe(text);
    expect(utf8ByteLength(text)).toBe(new TextEncoder().encode(text).length);
  });

  it("accepts whitespace and unpadded base64", () => {
    expect(decodeUtf8(base64ToBytes("aGVs\nbG8"))).toBe("hello");
    expect(decodeUtf8(base64ToBytes("YQ"))).toBe("a");
    expect(base64ToBytes("").length).toBe(0);
  });

  it("rejects malformed base64", () => {
    expect(() => base64ToBytes("not base64!")).toThrow(Base64Error);
    expect(() => base64ToBytes("a")).toThrow(Base64Error);
    expect(() => base64ToBytes("YQ=")).toThrow(Base64Error);
  });

  it("decodes latin1-packed UTF-8 doc lines", () => {
    // "é" is 0xc3 0xa9 in UTF-8; Overleaf sends those bytes as latin1 chars.
    const packed = String.fromCharCode(0xc3, 0xa9);
    expect(latin1ToUtf8(packed)).toBe("é");
  });
});

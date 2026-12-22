import { describe, expect, it } from "vitest";
import {
  CredentialConfigError,
  CredentialDecryptError,
  cookieAad,
  csrfAad,
  decryptCredential,
  encryptCredential,
  randomToken,
  sha256Base64Url,
  sha256Hex,
} from "../src/crypto";

const KEY = "test-credential-key-0123456789abcdef0123456789abcdef";

describe("token and hash helpers", () => {
  it("generates random base64url tokens and matching hashes", async () => {
    const token = randomToken(32);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken(32)).not.toBe(token);
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(await sha256Base64Url("abc")).toBe(
      "ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0",
    );
  });

});

describe("credential encryption", () => {
  it("round-trips a cookie bound to user + field AAD", async () => {
    const cookie = "overleaf_session2=s%3Aabc.def; other=1";
    const sealed = await encryptCredential(KEY, cookie, cookieAad("user-1"));
    expect(sealed).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(sealed).not.toContain("overleaf_session2");
    expect(sealed).not.toContain("abc");
    expect(await decryptCredential(KEY, sealed, cookieAad("user-1"))).toBe(cookie);
  });

  it("uses a fresh IV for every encryption", async () => {
    const a = await encryptCredential(KEY, "same", cookieAad("user-1"));
    const b = await encryptCredential(KEY, "same", cookieAad("user-1"));
    expect(a).not.toBe(b);
  });

  it("rejects a ciphertext moved to another user or field", async () => {
    const sealed = await encryptCredential(KEY, "secret", cookieAad("user-1"));
    await expect(decryptCredential(KEY, sealed, cookieAad("user-2"))).rejects.toBeInstanceOf(
      CredentialDecryptError,
    );
    await expect(decryptCredential(KEY, sealed, csrfAad("user-1"))).rejects.toBeInstanceOf(
      CredentialDecryptError,
    );
  });

  it("rejects the wrong key, tampered ciphertext and malformed values", async () => {
    const sealed = await encryptCredential(KEY, "secret", cookieAad("user-1"));
    const otherKey = "another-credential-key-0123456789abcdef0123456789";
    await expect(
      decryptCredential(otherKey, sealed, cookieAad("user-1")),
    ).rejects.toBeInstanceOf(CredentialDecryptError);

    const parts = sealed.split(".");
    const last = parts[2]!;
    const flipped = `${last[0] === "A" ? "B" : "A"}${last.slice(1)}`;
    await expect(
      decryptCredential(KEY, `${parts[0]}.${parts[1]}.${flipped}`, cookieAad("user-1")),
    ).rejects.toBeInstanceOf(CredentialDecryptError);

    await expect(decryptCredential(KEY, "v2.aaa.bbb", cookieAad("u"))).rejects.toBeInstanceOf(
      CredentialDecryptError,
    );
    await expect(decryptCredential(KEY, "not-a-token", cookieAad("u"))).rejects.toBeInstanceOf(
      CredentialDecryptError,
    );
  });

  it("refuses a missing or short key", async () => {
    await expect(encryptCredential(undefined, "x", "aad")).rejects.toBeInstanceOf(
      CredentialConfigError,
    );
    await expect(encryptCredential("too-short", "x", "aad")).rejects.toBeInstanceOf(
      CredentialConfigError,
    );
    const sealed = await encryptCredential(KEY, "x", "aad");
    await expect(decryptCredential(undefined, sealed, "aad")).rejects.toBeInstanceOf(
      CredentialConfigError,
    );
  });
});

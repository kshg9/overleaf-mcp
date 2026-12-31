// Token helpers and AES-GCM encryption for the stored Overleaf cookie/CSRF
// bundle.

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  const padded =
    value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Random URL-safe token. 32 bytes becomes 43 characters, enough for PKCE and sessions. */
export function randomToken(byteLength = 32): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(byteLength)));
}

async function sha256Bytes(value: string): Promise<Uint8Array<ArrayBuffer>> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return new Uint8Array(digest);
}

/** SHA-256 of a string, base64url encoded (the PKCE S256 code challenge). */
export async function sha256Base64Url(value: string): Promise<string> {
  return base64UrlEncode(await sha256Bytes(value));
}

/** SHA-256 of a string, lowercase hex (console session tokens are stored hashed). */
export async function sha256Hex(value: string): Promise<string> {
  const bytes = await sha256Bytes(value);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// ---- credential encryption ----

const CREDENTIAL_VERSION = "v1";
const IV_BYTES = 12;

export class CredentialConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CredentialConfigError";
  }
}

export class CredentialDecryptError extends Error {
  constructor(message = "Stored Overleaf credential could not be decrypted.") {
    super(message);
    this.name = "CredentialDecryptError";
  }
}

async function deriveCredentialKey(secret: string): Promise<CryptoKey> {
  const secretBytes = new TextEncoder().encode(secret);
  if (secretBytes.length < 32) {
    throw new CredentialConfigError("OVERLEAF_CREDENTIAL_KEY must be at least 32 bytes.");
  }
  const keyMaterial = await crypto.subtle.digest("SHA-256", secretBytes);
  return crypto.subtle.importKey("raw", keyMaterial, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

/**
 * Encrypt a credential value with AES-256-GCM. The output is
 * `v1.<iv-b64url>.<ciphertext-b64url>`; AAD binds the ciphertext to the owning
 * user and field so rows cannot be swapped between accounts.
 */
export async function encryptCredential(
  secret: string | undefined,
  plaintext: string,
  aad: string,
): Promise<string> {
  if (!secret) throw new CredentialConfigError("OVERLEAF_CREDENTIAL_KEY is not configured.");
  const key = await deriveCredentialKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(aad) },
    key,
    new TextEncoder().encode(plaintext),
  );
  return `${CREDENTIAL_VERSION}.${base64UrlEncode(iv)}.${base64UrlEncode(new Uint8Array(ciphertext))}`;
}

export async function decryptCredential(
  secret: string | undefined,
  encoded: string,
  aad: string,
): Promise<string> {
  if (!secret) throw new CredentialConfigError("OVERLEAF_CREDENTIAL_KEY is not configured.");
  const parts = encoded.split(".");
  if (parts.length !== 3 || parts[0] !== CREDENTIAL_VERSION) {
    throw new CredentialDecryptError();
  }
  let iv: Uint8Array<ArrayBuffer>;
  let ciphertext: Uint8Array<ArrayBuffer>;
  try {
    iv = base64UrlDecode(parts[1]!);
    ciphertext = base64UrlDecode(parts[2]!);
  } catch {
    throw new CredentialDecryptError();
  }
  if (iv.length !== IV_BYTES) throw new CredentialDecryptError();
  const key = await deriveCredentialKey(secret);
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(aad) },
      key,
      ciphertext,
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    throw new CredentialDecryptError();
  }
}

export function cookieAad(userId: string): string {
  return `overleaf:${userId}:cookie`;
}

export function csrfAad(userId: string): string {
  return `overleaf:${userId}:csrf`;
}

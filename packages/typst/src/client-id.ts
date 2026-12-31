// 8-character nanoid-style client id attached to typst.app REST/GraphQL calls
// via X-Typst-Client-Id.

const ALPHABET = "useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict";

export function generateClientId(size = 8): string {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  let id = "";
  for (let i = 0; i < size; i++) {
    id += ALPHABET[bytes[i]! & 63];
  }
  return id;
}

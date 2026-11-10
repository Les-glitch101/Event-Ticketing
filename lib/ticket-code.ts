import { randomBytes } from "node:crypto";

// Crockford base32: no I, L, O or U, so a code read off a phone screen and typed
// at the door cannot be confused with 1 or 0. US-12 asks for 128 bits with
// dashes, which is 26 characters below, grouped for typing.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function generateTicketCode() {
  const bytes = randomBytes(16);
  let bits = "";
  for (const byte of bytes) {
    bits += byte.toString(2).padStart(8, "0");
  }

  let code = "";
  for (let index = 0; index < bits.length; index += 5) {
    const chunk = bits.slice(index, index + 5).padEnd(5, "0");
    code += ALPHABET[Number.parseInt(chunk, 2)];
  }

  // 26 characters become groups of four: XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX
  return code.match(/.{1,4}/g)?.join("-") ?? code;
}

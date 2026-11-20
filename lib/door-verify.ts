// Verifying the door bundle in the browser. The signing key is private to the
// server; only the public half travels, so an edited bundle fails here rather
// than letting the door admit a code the server never issued.
import { fromBase64Url } from "@/lib/base64url";
import type { DoorBundleEnvelope, DoorBundlePayload } from "@/lib/door-types";

export async function verifyEnvelope(
  envelope: DoorBundleEnvelope,
): Promise<DoorBundlePayload | null> {
  const { publicKey } = envelope;
  if (
    publicKey?.kty !== "EC" ||
    publicKey.crv !== "P-256" ||
    !publicKey.x ||
    !publicKey.y
  ) {
    return null;
  }

  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", x: publicKey.x, y: publicKey.y, ext: true },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );

    const payload = fromBase64Url(envelope.payload);
    const verified = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      fromBase64Url(envelope.signature),
      payload,
    );
    if (!verified) {
      return null;
    }

    const parsed = JSON.parse(
      new TextDecoder().decode(payload),
    ) as DoorBundlePayload;
    return parsed?.v === 1 ? parsed : null;
  } catch {
    return null;
  }
}

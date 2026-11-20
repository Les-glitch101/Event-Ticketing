// Signs the bundle the door keeps on a phone. The private key never leaves the
// server: the envelope carries the payload bytes, a signature over them and the
// public half, so the browser can prove the bundle is the one this server made.
import { toBase64Url } from "@/lib/base64url";
import { checkinWindow } from "@/lib/checkin";
import { signingJwk, warnDevelopmentSigningKey } from "@/lib/signing-key";
import type {
  DoorBundleEnvelope,
  DoorBundlePayload,
  DoorBundleTicket,
} from "@/lib/door-types";

export async function signBundle(
  payload: DoorBundlePayload,
): Promise<DoorBundleEnvelope> {
  // Signing is where a production deployment with the committed key would
  // otherwise keep working silently, so the warning is repeated here.
  warnDevelopmentSigningKey();
  const jwk = signingJwk();
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    bytes,
  );

  return {
    payload: toBase64Url(bytes),
    signature: toBase64Url(new Uint8Array(signature)),
    publicKey: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y },
  };
}

export type BundleSource = {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  scannedById: string;
  scannedByName: string;
  tickets: Array<{
    code: string;
    status: string;
    checkedInAt: Date | null;
    checkedInByName: string | null;
    attendeeName: string;
    typeName: string;
  }>;
};

// Only valid and used tickets are worth carrying: a cancelled one is refused
// either way, and an unknown code is refused without a ticket at all.
export function buildBundlePayload(
  source: BundleSource,
  issuedAt = new Date(),
): DoorBundlePayload {
  const { opensAt, closesAt } = checkinWindow(source.startsAt, source.endsAt);
  const tickets: DoorBundleTicket[] = source.tickets.map((ticket) => ({
    code: ticket.code,
    status: ticket.status,
    attendeeName: ticket.attendeeName,
    typeName: ticket.typeName,
    checkedInAt: ticket.checkedInAt?.toISOString() ?? null,
    checkedInByName: ticket.checkedInByName,
  }));

  return {
    v: 1,
    issuedAt: issuedAt.toISOString(),
    event: {
      id: source.id,
      title: source.title,
      startsAt: source.startsAt.toISOString(),
      endsAt: source.endsAt.toISOString(),
    },
    door: {
      opensAt: opensAt.toISOString(),
      closesAt: closesAt.toISOString(),
    },
    scannedBy: { id: source.scannedById, name: source.scannedByName },
    tickets,
  };
}

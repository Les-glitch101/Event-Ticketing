// The shape of the signed bundle the door keeps on the phone, and the record it
// stores in IndexedDB. Shared by the server that signs it, the browser that
// verifies it and the page that renders it.
export type DoorBundleTicket = {
  code: string;
  status: string;
  attendeeName: string;
  typeName: string;
  checkedInAt: string | null;
  checkedInByName: string | null;
};

export type DoorBundlePayload = {
  v: 1;
  issuedAt: string;
  event: {
    id: string;
    title: string;
    startsAt: string;
    endsAt: string;
  };
  door: {
    opensAt: string;
    closesAt: string;
  };
  scannedBy: {
    id: string;
    name: string;
  };
  tickets: DoorBundleTicket[];
};

// The payload travels as base64url text, not as JSON, so the bytes the browser
// verifies are exactly the bytes the server signed. Re-serialising an object
// could reorder keys and break the signature.
export type DoorBundleEnvelope = {
  payload: string;
  signature: string;
  publicKey: JsonWebKey;
};

export type StoredBundle = {
  eventId: string;
  savedAt: string;
  payload: DoorBundlePayload;
};

export type QueuedScan = {
  clientScanId: string;
  eventId: string;
  code: string;
  scannedAt: string;
  result: "accepted";
};

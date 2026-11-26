// The shape of the signed bundle the door keeps on the phone, and the record it
// stores in IndexedDB. Shared by the server that signs it, the browser that
// verifies it and the page that renders it.
import type { ScanOutcome } from "@/lib/checkin-types";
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

// What the phone sends back and what the server answers with. The device's own
// id travels with the scan so the server can recognise it on a retry.
export type QueuedScanUpload = {
  clientScanId: string;
  code: string;
  scannedAt: string;
};

export type DoorSyncOutcome = {
  clientScanId: string;
  // duplicate means the server had already applied this exact scan.
  result: ScanOutcome | "duplicate";
  message: string;
};

export type DoorSyncResponse = {
  outcomes: DoorSyncOutcome[];
  accepted: number;
  refused: number;
};

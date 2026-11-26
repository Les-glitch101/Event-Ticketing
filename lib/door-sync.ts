"use client";

// Sending the queue an offline door built up. Nothing here decides a scan: the
// server replays each one against the same rules the phone used, and answers
// with what it did, so the phone can drop exactly the scans that were handled.
import { deleteScan, listScans } from "@/lib/door-storage";
import type { DoorSyncOutcome, DoorSyncResponse } from "@/lib/door-types";

// Matches MAX_SYNC_BATCH on the server. A longer queue is sent in turns rather
// than refused, so a busy door catches up over a few requests.
const BATCH_SIZE = 200;

// A request made with no network, or over Wi-Fi that is up but reaching
// nothing, can hang for a very long time. The door has other things to do, so
// the send gives up quickly and leaves the queue where it is.
const SYNC_TIMEOUT_MS = 15_000;

const OFFLINE_ERROR =
  "There is no connection, so the scans stay on this device.";

export type SyncReport = {
  ok: boolean;
  // How many queue entries the server answered for.
  synced: number;
  accepted: number;
  // Scans the server would not apply, with the words a volunteer needs.
  refused: DoorSyncOutcome[];
  error?: string;
};

export async function syncQueuedScans(eventId: string): Promise<SyncReport> {
  const queued = await listScans(eventId).catch(() => []);
  if (queued.length === 0) {
    return { ok: true, synced: 0, accepted: 0, refused: [] };
  }

  // The browser already knows there is no connection: do not wait on a request
  // that can only fail, so scanning carries on immediately.
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return {
      ok: false,
      synced: 0,
      accepted: 0,
      refused: [],
      error: OFFLINE_ERROR,
    };
  }

  const batch = queued.slice(0, BATCH_SIZE);

  let response: Response;
  try {
    response = await fetch(`/api/events/${eventId}/door-scans`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
      body: JSON.stringify({
        scans: batch.map((scan) => ({
          clientScanId: scan.clientScanId,
          code: scan.code,
          scannedAt: scan.scannedAt,
        })),
      }),
    });
  } catch {
    return {
      ok: false,
      synced: 0,
      accepted: 0,
      refused: [],
      error: OFFLINE_ERROR,
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      synced: 0,
      accepted: 0,
      refused: [],
      error:
        response.status === 401
          ? "Sign in again to send the scans kept on this device."
          : `The server would not take the scans (${response.status}). They are still on this device.`,
    };
  }

  let body: DoorSyncResponse;
  try {
    body = (await response.json()) as DoorSyncResponse;
  } catch {
    return {
      ok: false,
      synced: 0,
      accepted: 0,
      refused: [],
      error: "The server's answer could not be read. The scans are still on this device.",
    };
  }

  const outcomes = Array.isArray(body.outcomes) ? body.outcomes : [];

  // Only the scans the server answered for leave the queue. Anything it did not
  // mention stays, and the next sync tries again.
  for (const outcome of outcomes) {
    if (typeof outcome?.clientScanId === "string" && outcome.clientScanId) {
      await deleteScan(outcome.clientScanId).catch(() => {});
    }
  }

  return {
    ok: true,
    synced: outcomes.length,
    accepted: outcomes.filter((outcome) => outcome.result === "accepted")
      .length,
    refused: outcomes.filter(
      (outcome) => outcome.result !== "accepted" && outcome.result !== "duplicate",
    ),
  };
}

// Applying the scans an offline door took. The phone already decided them with
// lib/checkin-decision; this is the write side, run when the phone reaches the
// server again. Two things make a retried sync safe: the scan keeps the time it
// really happened, so one taken inside the door's hours is not refused for
// having been synced after midnight, and every row carries the device's own
// scan id, which is unique, so replaying a batch cannot admit a ticket twice.
import {
  checkinWindow,
  doorTicket,
  logAttempt,
  TICKET_FIELDS,
  type ScannedTicket,
} from "@/lib/checkin";
import {
  codeVariants,
  decideCheckin,
  normaliseCode,
} from "@/lib/checkin-decision";
import type { ScanOutcome } from "@/lib/checkin-types";
import type {
  DoorSyncOutcome,
  DoorSyncResponse,
  QueuedScanUpload,
} from "@/lib/door-types";
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/session";

// A phone can hold a whole evening. Two hundred is more than an event is likely
// to have and small enough that one request still finishes quickly on mobile.
export const MAX_SYNC_BATCH = 200;

// A phone's clock is not the server's. Ten minutes is tolerated because the door
// window is hours wide; anything further into the future is a clock that is
// wrong, and applying it would record an admission that has not happened yet.
const CLOCK_SKEW_MS = 10 * 60 * 1000;

const MAX_ID_LENGTH = 120;

type SyncableEvent = {
  id: string;
  startsAt: Date;
  endsAt: Date;
};

export async function applyQueuedScans(
  user: SessionUser,
  event: SyncableEvent,
  scans: QueuedScanUpload[],
): Promise<DoorSyncResponse> {
  // One at a time: each scan reads the ticket, claims it and writes its row, and
  // SQLite is happier without several writers on the same row at once.
  const outcomes: DoorSyncOutcome[] = [];
  for (const scan of scans) {
    outcomes.push(await applyOne(user, event, scan));
  }

  const accepted = outcomes.filter((outcome) => outcome.result === "accepted");
  return {
    outcomes,
    accepted: accepted.length,
    refused: outcomes.filter(
      (outcome) => outcome.result !== "accepted" && outcome.result !== "duplicate",
    ).length,
  };
}

async function applyOne(
  user: SessionUser,
  event: SyncableEvent,
  scan: QueuedScanUpload,
): Promise<DoorSyncOutcome> {
  const clientScanId =
    typeof scan?.clientScanId === "string" ? scan.clientScanId.trim() : "";
  if (!clientScanId || clientScanId.length > MAX_ID_LENGTH) {
    return {
      clientScanId: clientScanId || "(no id)",
      result: "unknown",
      message:
        "This scan arrived without a usable id, so it could not be matched to the queue and was not applied.",
    };
  }

  // The id is the whole idempotency story: a second sync of the same batch stops
  // here instead of writing a second admission.
  const already = await prisma.checkIn.findUnique({
    where: { clientScanId },
    select: { result: true },
  });
  if (already) {
    return {
      clientScanId,
      result: "duplicate",
      message: `Already synced earlier as ${already.result}.`,
    };
  }

  const scannedAt = new Date(scan.scannedAt);
  if (Number.isNaN(scannedAt.getTime())) {
    return {
      clientScanId,
      result: "unknown",
      message: "This scan had no usable time, so it was not applied.",
    };
  }
  if (scannedAt.getTime() > Date.now() + CLOCK_SKEW_MS) {
    return {
      clientScanId,
      result: "unknown",
      message:
        "This phone's clock is ahead of the server, so the scan could not be placed in the door's hours.",
    };
  }

  const code = normaliseCode(typeof scan.code === "string" ? scan.code : "");
  const ticket =
    code.length < 6
      ? null
      : ((await prisma.ticket.findFirst({
          where: { code: { in: codeVariants(code) } },
          select: TICKET_FIELDS,
        })) as ScannedTicket | null);

  if (!ticket) {
    // Nothing to point a check_ins row at, and the door refused unknowns too, so
    // an accepted scan whose ticket has vanished is reported and dropped.
    return {
      clientScanId,
      result: "unknown",
      message: "No ticket has that code.",
    };
  }

  const { opensAt, closesAt } = checkinWindow(event.startsAt, event.endsAt);
  // The decision is made at the time of the scan, not at the time of the sync.
  const decision = decideCheckin({
    ticket: doorTicket(ticket),
    eventId: event.id,
    opensAt,
    closesAt,
    now: scannedAt,
  });

  if (decision.result !== "accepted") {
    await record(clientScanId, ticket.id, user.id, decision.result, scannedAt);
    return {
      clientScanId,
      result: decision.result,
      message: decision.message,
    };
  }

  // The same conditional claim the online door makes, so an offline admission and
  // an online one cannot both win: whoever writes the ticket first keeps it.
  const claimed = await prisma.ticket.updateMany({
    where: { id: ticket.id, status: "valid" },
    data: { status: "used", checkedInAt: scannedAt, checkedInById: user.id },
  });

  if (claimed.count === 0) {
    // Someone else admitted this ticket between the read and the update. The
    // queued admission is recorded as a refusal, not silently written over their
    // door time.
    const fresh = (await prisma.ticket.findUnique({
      where: { id: ticket.id },
      select: TICKET_FIELDS,
    })) as ScannedTicket | null;

    const raced = doorTicket(fresh ?? ticket);
    const refused = decideCheckin({
      ticket:
        raced.status === "cancelled" ? raced : { ...raced, status: "used" },
      eventId: event.id,
      opensAt,
      closesAt,
      now: scannedAt,
    });
    await record(clientScanId, ticket.id, user.id, refused.result, scannedAt);
    return {
      clientScanId,
      result: refused.result,
      message: refused.message,
    };
  }

  await record(clientScanId, ticket.id, user.id, "accepted", scannedAt);
  return {
    clientScanId,
    result: "accepted",
    message: decision.message,
  };
}

// Writing the row is the last step of a sync, and its unique id is what turns a
// replay into a duplicate. Two syncs racing on one id therefore leave one row.
async function record(
  clientScanId: string,
  ticketId: string,
  scannedById: string,
  result: ScanOutcome,
  scannedAt: Date,
) {
  try {
    await logAttempt(ticketId, scannedById, result, scannedAt, clientScanId);
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") {
      throw error;
    }
  }
}

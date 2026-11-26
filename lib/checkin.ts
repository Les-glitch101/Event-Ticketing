import {
  codeVariants,
  decideCheckin,
  normaliseCode,
  type DoorTicket,
} from "@/lib/checkin-decision";
import type { ScanOutcome, ScanResult } from "@/lib/checkin-types";
import { formatWhen } from "@/lib/datetime";
import { findOwnedEvent, RuleError } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import { takeRateLimit } from "@/lib/rate-limit";
import type { SessionUser } from "@/lib/session";

export { normaliseCode };

const HOUR = 60 * 60 * 1000;

// US-19: the door is open from two hours before the start until three hours
// after the end. Outside that, a scan is refused rather than quietly accepted,
// so a ticket cannot be burnt days early.
export const CHECKIN_OPENS_BEFORE_HOURS = 2;
export const CHECKIN_CLOSES_AFTER_HOURS = 3;

// A volunteer works a ticket every few seconds, so sixty scans a minute leaves
// any real door untouched. It is per organiser and per event, and refusals and
// unknown codes count too: the risk is a scripted client flooding check_ins,
// not someone guessing a 128-bit code. The limit lives with the scan rule so
// every caller, including the form and the camera, goes through it.
export const SCAN_RATE_LIMIT = 60;
export const SCAN_RATE_WINDOW_MS = 60 * 1000;

export function checkinWindow(startsAt: Date, endsAt: Date) {
  return {
    opensAt: new Date(
      startsAt.getTime() - CHECKIN_OPENS_BEFORE_HOURS * HOUR,
    ),
    closesAt: new Date(
      endsAt.getTime() + CHECKIN_CLOSES_AFTER_HOURS * HOUR,
    ),
  };
}

export const TICKET_FIELDS = {
  id: true,
  code: true,
  status: true,
  eventId: true,
  checkedInAt: true,
  checkedInBy: { select: { name: true } },
  attendee: { select: { name: true } },
  ticketType: { select: { name: true } },
  event: { select: { title: true } },
} as const;

export type ScannedTicket = {
  id: string;
  code: string;
  status: string;
  eventId: string;
  checkedInAt: Date | null;
  checkedInBy: { name: string } | null;
  attendee: { name: string };
  ticketType: { name: string };
  event: { title: string };
};

// The database row in the shape the shared decision takes, so the online scan
// and the offline door answer from the same fields.
export function doorTicket(ticket: ScannedTicket): DoorTicket {
  return {
    code: ticket.code,
    status: ticket.status,
    eventId: ticket.eventId,
    eventTitle: ticket.event.title,
    attendeeName: ticket.attendee.name,
    typeName: ticket.ticketType.name,
    checkedInAt: ticket.checkedInAt,
    checkedInByName: ticket.checkedInBy?.name ?? null,
  };
}

export function logAttempt(
  ticketId: string,
  scannedById: string,
  result: ScanOutcome,
  scannedAt: Date,
  clientScanId?: string,
) {
  // Every scan against a real ticket leaves a row, refusals included, so the
  // organiser can see that the code was presented and why it was turned away.
  // A replayed offline scan also carries the id the phone gave it, which is what
  // stops a retried sync from counting the same admission twice.
  return prisma.checkIn.create({
    data: {
      ticketId,
      scannedById,
      result,
      scannedAt,
      clientScanId: clientScanId ?? null,
    },
  });
}

// US-16, US-17, US-18 and BR-07. The decision lives in lib/checkin-decision.ts,
// shared with the offline door; this function adds the database side: the
// conditional update that makes admission single-use and the check_ins row.
export async function scanTicket(
  user: SessionUser,
  eventId: string,
  rawCode: string,
): Promise<ScanResult> {
  // BR-12: the check-in page belongs to the event's organiser, and an admin.
  const event = await findOwnedEvent(user, eventId);
  if (!event) {
    throw new RuleError("That event does not exist.");
  }
  if (event.status !== "published") {
    throw new RuleError(
      event.status === "cancelled"
        ? "This event was cancelled, so there is no door to work."
        : "Publish the event before opening the door.",
    );
  }

  const limit = takeRateLimit(
    `scan:${user.id}:${event.id}`,
    SCAN_RATE_LIMIT,
    SCAN_RATE_WINDOW_MS,
  );
  if (!limit.allowed) {
    throw new RuleError(
      `Too many scans in a row. Wait ${limit.retryAfterSeconds} seconds before scanning again.`,
    );
  }

  const code = normaliseCode(rawCode);
  const unknown: ScanResult = {
    result: "unknown",
    message: "No ticket has that code.",
  };
  if (code.length < 6) {
    return unknown;
  }

  const ticket = (await prisma.ticket.findFirst({
    where: { code: { in: codeVariants(code) } },
    select: TICKET_FIELDS,
  })) as ScannedTicket | null;

  if (!ticket) {
    // There is no ticket row to point a check_ins row at, so an unknown code is
    // the one refusal that leaves no log entry.
    return unknown;
  }

  const now = new Date();
  const { opensAt, closesAt } = checkinWindow(event.startsAt, event.endsAt);
  const decision = decideCheckin({
    ticket: doorTicket(ticket),
    eventId: event.id,
    opensAt,
    closesAt,
    now,
  });

  if (decision.result !== "accepted") {
    await logAttempt(ticket.id, user.id, decision.result, now);
    return decision;
  }

  const claimed = await prisma.ticket.updateMany({
    where: { id: ticket.id, status: "valid" },
    data: { status: "used", checkedInAt: now, checkedInById: user.id },
  });

  if (claimed.count === 0) {
    // Another scan won the race between the read above and this update.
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
      now,
    });
    await logAttempt(ticket.id, user.id, refused.result, now);
    return refused;
  }

  await logAttempt(ticket.id, user.id, "accepted", now);
  return decision;
}

// For the page header. Cancelled tickets are left out because they are not
// coming through the door at all.
export async function checkinStats(eventId: string) {
  const [used, issued] = await Promise.all([
    prisma.ticket.count({ where: { eventId, status: "used" } }),
    prisma.ticket.count({
      where: { eventId, status: { in: ["valid", "used"] } },
    }),
  ]);

  return { used, issued };
}

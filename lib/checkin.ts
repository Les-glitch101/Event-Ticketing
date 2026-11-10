import type { ScanOutcome, ScanResult } from "@/lib/checkin-types";
import { formatWhen } from "@/lib/datetime";
import { findOwnedEvent, RuleError } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/session";

const HOUR = 60 * 60 * 1000;

// US-19: the door is open from two hours before the start until three hours
// after the end. Outside that, a scan is refused rather than quietly accepted,
// so a ticket cannot be burnt days early.
export const CHECKIN_OPENS_BEFORE_HOURS = 2;
export const CHECKIN_CLOSES_AFTER_HOURS = 3;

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

// US-15: dashes, case and stray spaces are presentation, not information. The
// stored code keeps its dashes, so both the bare and the dashed form are looked
// up, which also covers the older codes in the seed data that have no dashes.
export function normaliseCode(raw: string) {
  return raw.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

function codeVariants(normalised: string) {
  const dashed = normalised.match(/.{1,4}/g)?.join("-") ?? normalised;
  return Array.from(new Set([normalised, dashed]));
}

const TICKET_FIELDS = {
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

type ScannedTicket = {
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

function summary(ticket: ScannedTicket) {
  return {
    code: ticket.code,
    attendeeName: ticket.attendee.name,
    typeName: ticket.ticketType.name,
  };
}

function logAttempt(
  ticketId: string,
  scannedById: string,
  result: ScanOutcome,
  scannedAt: Date,
) {
  // Every scan against a real ticket leaves a row, refusals included, so the
  // organiser can see that the code was presented and why it was turned away.
  return prisma.checkIn.create({
    data: { ticketId, scannedById, result, scannedAt },
  });
}

function alreadyUsed(ticket: ScannedTicket): ScanResult {
  const when = ticket.checkedInAt ? formatWhen(ticket.checkedInAt) : "earlier";
  const who = ticket.checkedInBy?.name ?? "someone";
  return {
    result: "already_used",
    message: `Already used at ${when} by ${who}. The ticket was not changed.`,
    ticket: summary(ticket),
  };
}

// US-16, US-17, US-18 and BR-07. The move from valid to used is one conditional
// update: two volunteers scanning the same code at once produce exactly one
// accepted scan, because only the first update matches a ticket that is still
// valid. Nothing else about the ticket is touched by a refusal.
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

  if (ticket.eventId !== event.id) {
    await logAttempt(ticket.id, user.id, "wrong_event", now);
    return {
      result: "wrong_event",
      message: `This ticket is for ${ticket.event.title}, not this event.`,
      ticket: summary(ticket),
    };
  }

  if (ticket.status === "cancelled") {
    await logAttempt(ticket.id, user.id, "cancelled", now);
    return {
      result: "cancelled",
      message: "This ticket was cancelled, so it is not valid.",
      ticket: summary(ticket),
    };
  }

  if (now < opensAt || now > closesAt) {
    await logAttempt(ticket.id, user.id, "outside_window", now);
    return {
      result: "outside_window",
      message: `Scanning is closed for this event. It opens at ${formatWhen(opensAt)} and closes at ${formatWhen(closesAt)}.`,
      ticket: summary(ticket),
    };
  }

  if (ticket.status === "used") {
    await logAttempt(ticket.id, user.id, "already_used", now);
    return alreadyUsed(ticket);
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

    if (fresh?.status === "cancelled") {
      await logAttempt(ticket.id, user.id, "cancelled", now);
      return {
        result: "cancelled",
        message: "This ticket was cancelled, so it is not valid.",
        ticket: summary(fresh),
      };
    }

    await logAttempt(ticket.id, user.id, "already_used", now);
    return alreadyUsed(fresh ?? ticket);
  }

  await logAttempt(ticket.id, user.id, "accepted", now);
  return {
    result: "accepted",
    message: `Admitted: ${ticket.attendee.name}, ${ticket.ticketType.name}, ${ticket.code}.`,
    ticket: summary(ticket),
  };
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

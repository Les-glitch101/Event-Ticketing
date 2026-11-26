// The part of a scan that needs no database: given a ticket's current state and
// the door's window, say what should happen. The server scan and the offline
// door both call this, so the two cannot drift into different rules.
import type { ScanResult } from "@/lib/checkin-types";
import { formatWhen } from "@/lib/datetime";

export type DoorTicket = {
  code: string;
  status: string;
  eventId: string;
  eventTitle: string;
  attendeeName: string;
  typeName: string;
  checkedInAt: Date | null;
  checkedInByName: string | null;
};

// US-15: dashes, case and stray spaces are presentation, not information. The
// stored code keeps its dashes, so both the bare and the dashed form are looked
// up, which also covers the older codes in the seed data that have no dashes.
export function normaliseCode(raw: string) {
  return raw.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

// The code as the ticket prints it: groups of four characters with a dash
// between them. The box adds the dashes while typing, so a volunteer never has
// to reach for one, and a pasted code is tidied the same way.
export function formatCodeForTyping(raw: string) {
  const clean = normaliseCode(raw).slice(0, 26);
  return clean.match(/.{1,4}/g)?.join("-") ?? clean;
}

export function codeVariants(normalised: string) {
  const dashed = normalised.match(/.{1,4}/g)?.join("-") ?? normalised;
  return Array.from(new Set([normalised, dashed]));
}

function summary(ticket: DoorTicket) {
  return {
    code: ticket.code,
    attendeeName: ticket.attendeeName,
    typeName: ticket.typeName,
  };
}

function alreadyUsed(ticket: DoorTicket): ScanResult {
  const when = ticket.checkedInAt ? formatWhen(ticket.checkedInAt) : "earlier";
  const who = ticket.checkedInByName ?? "someone";
  return {
    result: "already_used",
    message: `Already used at ${when} by ${who}. The ticket was not changed.`,
    ticket: summary(ticket),
  };
}

// US-16 to US-19 and BR-07, in the order the door answers them: wrong event,
// cancelled, outside the window, already used, otherwise admitted. The caller
// owns the write that turns a valid ticket into a used one.
export function decideCheckin(input: {
  ticket: DoorTicket;
  eventId: string;
  opensAt: Date;
  closesAt: Date;
  now: Date;
}): ScanResult {
  const { ticket, eventId, opensAt, closesAt, now } = input;

  if (ticket.eventId !== eventId) {
    return {
      result: "wrong_event",
      message: `This ticket is for ${ticket.eventTitle}, not this event.`,
      ticket: summary(ticket),
    };
  }

  if (ticket.status === "cancelled") {
    return {
      result: "cancelled",
      message: "This ticket was cancelled, so it is not valid.",
      ticket: summary(ticket),
    };
  }

  if (now < opensAt || now > closesAt) {
    return {
      result: "outside_window",
      message: `Scanning is closed for this event. It opens at ${formatWhen(opensAt)} and closes at ${formatWhen(closesAt)}.`,
      ticket: summary(ticket),
    };
  }

  if (ticket.status === "used") {
    return alreadyUsed(ticket);
  }

  return {
    result: "accepted",
    message: `Admitted: ${ticket.attendeeName}, ${ticket.typeName}, ${ticket.code}.`,
    ticket: summary(ticket),
  };
}

import { beforeEach, describe, expect, it } from "vitest";

import { decideCheckin, type DoorTicket } from "@/lib/checkin-decision";
import {
  checkinStats,
  checkinWindow,
  normaliseCode,
  SCAN_RATE_LIMIT,
  scanTicket,
} from "@/lib/checkin";

import { makeEvent, makeTicket, makeType, makeUser, prisma, resetDb } from "./helpers";

const HOUR = 60 * 60 * 1000;

beforeEach(async () => {
  await resetDb();
});

// An event that started an hour ago and ends in an hour, so scanning is open.
async function openDoor() {
  const organiser = await makeUser("organiser");
  const attendee = await makeUser("attendee");
  const event = await makeEvent(organiser, {
    status: "published",
    startsAt: new Date(Date.now() - 1 * HOUR),
    endsAt: new Date(Date.now() + 1 * HOUR),
  });
  const type = await makeType(event.id, { name: "Standard", quantity: 20 });
  const ticket = await makeTicket({
    eventId: event.id,
    ticketTypeId: type.id,
    attendeeId: attendee.id,
  });

  return { organiser, attendee, event, type, ticket };
}

// Same door, but with times chosen here, for the edges of the window.
async function doorAt(startsAt: Date, endsAt: Date) {
  const organiser = await makeUser("organiser");
  const attendee = await makeUser("attendee");
  const event = await makeEvent(organiser, {
    status: "published",
    startsAt,
    endsAt,
  });
  const type = await makeType(event.id, { quantity: 5 });
  const ticket = await makeTicket({
    eventId: event.id,
    ticketTypeId: type.id,
    attendeeId: attendee.id,
  });

  return { organiser, attendee, event, type, ticket };
}

function logs(ticketId: string) {
  return prisma.checkIn.findMany({
    where: { ticketId },
    orderBy: { scannedAt: "asc" },
  });
}

describe("check-in (US-15 to US-19)", () => {
  it("admits a valid ticket and records the time and scanner", async () => {
    const { organiser, event, ticket } = await openDoor();

    const result = await scanTicket(organiser, event.id, ticket.code);
    expect(result.result).toBe("accepted");
    expect(result.message).toContain("Admitted");

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.status).toBe("used");
    expect(after?.checkedInAt).not.toBeNull();
    expect(after?.checkedInById).toBe(organiser.id);

    const [entry] = await logs(ticket.id);
    expect(entry.result).toBe("accepted");
    expect(entry.scannedById).toBe(organiser.id);
  });

  it("accepts a code typed without dashes, in lower case and with spaces", async () => {
    const { organiser, event, ticket } = await openDoor();
    const typed = ` ${ticket.code.replace(/-/g, "").toLowerCase()} `;

    const result = await scanTicket(organiser, event.id, typed);
    expect(result.result).toBe("accepted");
  });

  it("refuses the second scan and keeps the first check-in", async () => {
    const { organiser, event, ticket } = await openDoor();

    await scanTicket(organiser, event.id, ticket.code);
    const first = await prisma.ticket.findUnique({ where: { id: ticket.id } });

    const second = await scanTicket(organiser, event.id, ticket.code);
    expect(second.result).toBe("already_used");
    expect(second.message).toMatch(/Already used at .* by /);

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.checkedInAt?.getTime()).toBe(first?.checkedInAt?.getTime());
    expect(after?.checkedInById).toBe(first?.checkedInById);

    const results = (await logs(ticket.id)).map((entry) => entry.result);
    expect(results).toEqual(["accepted", "already_used"]);
  });

  it("refuses a cancelled ticket and leaves it cancelled", async () => {
    const { organiser, attendee, event, type } = await openDoor();
    const cancelled = await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
      status: "cancelled",
    });

    const result = await scanTicket(organiser, event.id, cancelled.code);
    expect(result.result).toBe("cancelled");

    const after = await prisma.ticket.findUnique({
      where: { id: cancelled.id },
    });
    expect(after?.status).toBe("cancelled");
    expect(after?.checkedInAt).toBeNull();
  });

  it("refuses a code that was never issued and writes no log row", async () => {
    const { organiser, event } = await openDoor();

    const result = await scanTicket(organiser, event.id, "ZZZZ-ZZZZ-ZZZZ");
    expect(result.result).toBe("unknown");
    expect(await prisma.checkIn.count()).toBe(0);
  });

  it("refuses a ticket for a different event and names that event", async () => {
    const { organiser, event } = await openDoor();
    const otherEvent = await makeEvent(organiser, {
      status: "published",
      title: "Somewhere Else",
      startsAt: new Date(Date.now() - 1 * HOUR),
      endsAt: new Date(Date.now() + 1 * HOUR),
    });
    const otherType = await makeType(otherEvent.id, { quantity: 5 });
    const attendee = await makeUser("attendee");
    const foreignTicket = await makeTicket({
      eventId: otherEvent.id,
      ticketTypeId: otherType.id,
      attendeeId: attendee.id,
    });

    const result = await scanTicket(organiser, event.id, foreignTicket.code);
    expect(result.result).toBe("wrong_event");
    expect(result.message).toContain("Somewhere Else");

    const after = await prisma.ticket.findUnique({
      where: { id: foreignTicket.id },
    });
    expect(after?.status).toBe("valid");
  });

  it("refuses a scan before the door opens", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, {
      status: "published",
      startsAt: new Date(Date.now() + 5 * HOUR),
      endsAt: new Date(Date.now() + 7 * HOUR),
    });
    const type = await makeType(event.id, { quantity: 5 });
    const ticket = await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
    });

    const result = await scanTicket(organiser, event.id, ticket.code);
    expect(result.result).toBe("outside_window");
    expect(result.message).toMatch(/opens at .* and closes at /);

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.status).toBe("valid");
  });

  it("refuses a scan after the door has closed", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, {
      status: "published",
      startsAt: new Date(Date.now() - 8 * HOUR),
      endsAt: new Date(Date.now() - 4 * HOUR),
    });
    const type = await makeType(event.id, { quantity: 5 });
    const ticket = await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
    });

    const result = await scanTicket(organiser, event.id, ticket.code);
    expect(result.result).toBe("outside_window");
  });

  it("does not let another organiser work the door", async () => {
    const { event, ticket } = await openDoor();
    const other = await makeUser("organiser");

    await expect(
      scanTicket(other, event.id, ticket.code),
    ).rejects.toThrow(/does not exist/);

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.status).toBe("valid");
  });

  it("accepts exactly one of two scans arriving together", async () => {
    const { organiser, event, ticket } = await openDoor();

    const results = await Promise.all([
      scanTicket(organiser, event.id, ticket.code),
      scanTicket(organiser, event.id, ticket.code),
    ]);

    const outcomes = results.map((result) => result.result).sort();
    expect(outcomes).toEqual(["accepted", "already_used"]);

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.status).toBe("used");
  });
});

describe("scan flood limit", () => {
  it("caps one organiser on one event without touching another door", async () => {
    const door = await openDoor();
    const otherEvent = await makeEvent(door.organiser, {
      status: "published",
      startsAt: new Date(Date.now() - HOUR),
      endsAt: new Date(Date.now() + HOUR),
    });
    const otherType = await makeType(otherEvent.id, { quantity: 5 });
    const otherTicket = await makeTicket({
      eventId: otherEvent.id,
      ticketTypeId: otherType.id,
      attendeeId: door.attendee.id,
    });

    // The first scan admits the ticket; the rest are refusals. Both kinds use
    // the budget, which is what stops a loop of failing scans.
    for (let scan = 0; scan < SCAN_RATE_LIMIT; scan += 1) {
      await scanTicket(door.organiser, door.event.id, door.ticket.code);
    }

    await expect(
      scanTicket(door.organiser, door.event.id, door.ticket.code),
    ).rejects.toThrow(/Too many scans/);

    // The budget is per event, so the second door still works.
    await expect(
      scanTicket(door.organiser, otherEvent.id, otherTicket.code),
    ).resolves.toMatchObject({ result: "accepted" });
  });
});

describe("scan window (US-19)", () => {
  it("opens two hours before the start and closes three hours after the end", () => {
    const startsAt = new Date("2027-03-04T18:00:00.000Z");
    const endsAt = new Date("2027-03-04T22:00:00.000Z");

    const { opensAt, closesAt } = checkinWindow(startsAt, endsAt);
    expect(opensAt.toISOString()).toBe("2027-03-04T16:00:00.000Z");
    // Three hours after a 22:00 finish runs into the next day, which is the
    // case worth pinning down.
    expect(closesAt.toISOString()).toBe("2027-03-05T01:00:00.000Z");
  });

  it("admits a scan a minute after the door opens", async () => {
    // The event starts in two hours, so the door opened a minute ago.
    const now = Date.now();
    const startsAt = new Date(now + 2 * HOUR - 60_000);
    const { organiser, event, ticket } = await doorAt(
      startsAt,
      new Date(startsAt.getTime() + HOUR),
    );

    const result = await scanTicket(organiser, event.id, ticket.code);
    expect(result.result).toBe("accepted");
  });

  it("refuses a scan a minute before the door opens", async () => {
    // The event starts in two hours and a minute, so the door is still shut.
    const now = Date.now();
    const startsAt = new Date(now + 2 * HOUR + 60_000);
    const { organiser, event, ticket } = await doorAt(
      startsAt,
      new Date(startsAt.getTime() + HOUR),
    );

    const result = await scanTicket(organiser, event.id, ticket.code);
    expect(result.result).toBe("outside_window");

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.status).toBe("valid");
  });

  it("admits a scan a minute before the door closes", async () => {
    const now = Date.now();
    const { organiser, event, ticket } = await doorAt(
      new Date(now - 6 * HOUR),
      new Date(now - 3 * HOUR + 60_000),
    );

    const result = await scanTicket(organiser, event.id, ticket.code);
    expect(result.result).toBe("accepted");
  });

  it("refuses a scan a minute after the door closes", async () => {
    const now = Date.now();
    const { organiser, event, ticket } = await doorAt(
      new Date(now - 6 * HOUR),
      new Date(now - 3 * HOUR - 60_000),
    );

    const result = await scanTicket(organiser, event.id, ticket.code);
    expect(result.result).toBe("outside_window");
  });
});

describe("code entry (US-15)", () => {
  it("strips dashes, spaces and punctuation and ignores case", () => {
    expect(normaliseCode(" tix7-k4m9 q2xr ")).toBe("TIX7K4M9Q2XR");
    expect(normaliseCode("tix7-k4m9-q2xr")).toBe("tix7k4m9q2xr".toUpperCase());
    expect(normaliseCode("ti/x7.k4m9_q2xr")).toBe("TIX7K4M9Q2XR");
  });

  it("treats a too-short code as unknown without touching the database", async () => {
    const { organiser, event } = await openDoor();

    const result = await scanTicket(organiser, event.id, "ab-12");
    expect(result.result).toBe("unknown");
    expect(await prisma.checkIn.count()).toBe(0);
  });
});

describe("refusal order and logging", () => {
  it("reports a cancelled ticket even when the door is shut, and logs it", async () => {
    const { organiser, attendee, event, type } = await openDoor();
    // Same ticket, but the door will not open for another five hours.
    await prisma.event.update({
      where: { id: event.id },
      data: {
        startsAt: new Date(Date.now() + 5 * HOUR),
        endsAt: new Date(Date.now() + 7 * HOUR),
      },
    });
    const cancelled = await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
      status: "cancelled",
    });

    const result = await scanTicket(organiser, event.id, cancelled.code);
    expect(result.result).toBe("cancelled");

    const entries = await logs(cancelled.id);
    expect(entries).toHaveLength(1);
    expect(entries[0].result).toBe("cancelled");
    expect(entries[0].scannedById).toBe(organiser.id);
  });

  it("reports an already used ticket before the door opens, and does not re-time it", async () => {
    const { organiser, event, ticket } = await openDoor();
    await scanTicket(organiser, event.id, ticket.code);
    const admitted = await prisma.ticket.findUnique({
      where: { id: ticket.id },
    });

    await prisma.event.update({
      where: { id: event.id },
      data: {
        startsAt: new Date(Date.now() + 5 * HOUR),
        endsAt: new Date(Date.now() + 7 * HOUR),
      },
    });

    const result = await scanTicket(organiser, event.id, ticket.code);
    expect(result.result).toBe("outside_window");

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.checkedInAt?.getTime()).toBe(admitted?.checkedInAt?.getTime());
  });

  it("counts used and issued tickets for the header, leaving cancelled ones out", async () => {
    const { organiser, attendee, event, type, ticket } = await openDoor();
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        status: "used",
        checkedInAt: new Date(),
        checkedInById: organiser.id,
      },
    });
    await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
    });
    await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
      status: "cancelled",
    });

    expect(await checkinStats(event.id)).toEqual({ used: 1, issued: 2 });
  });
});

describe("simultaneous scans", () => {
  it("admits one of three scans and logs one admission", async () => {
    const { organiser, event, ticket } = await openDoor();

    const results = await Promise.all([
      scanTicket(organiser, event.id, ticket.code),
      scanTicket(organiser, event.id, ticket.code),
      scanTicket(organiser, event.id, ticket.code),
    ]);

    const outcomes = results.map((result) => result.result).sort();
    expect(outcomes).toEqual(["accepted", "already_used", "already_used"]);

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.status).toBe("used");

    const entries = await logs(ticket.id);
    expect(entries).toHaveLength(3);
    expect(entries.filter((entry) => entry.result === "accepted")).toHaveLength(
      1,
    );
    // Every attempt left a row, and all three happened at essentially the same
    // moment, which is what makes this a race rather than a sequence.
    expect(
      entries.every(
        (entry) => Math.abs(entry.scannedAt.getTime() - after!.checkedInAt!.getTime()) < 5_000,
      ),
    ).toBe(true);
  });
});

// The same decision the offline door runs on the phone. It needs no database,
// so these are the pure cases plus the words a volunteer reads.
describe("offline door decision", () => {
  const opensAt = new Date("2026-11-21T15:00:00Z");
  const closesAt = new Date("2026-11-22T02:00:00Z");
  const inWindow = new Date("2026-11-21T18:00:00Z");

  function ticket(overrides: Partial<DoorTicket> = {}): DoorTicket {
    return {
      code: "ABCD-EFGH-JKLM-NPQR",
      status: "valid",
      eventId: "event-1",
      eventTitle: "Jazz Night",
      attendeeName: "Thandi Mokoena",
      typeName: "Standard",
      checkedInAt: null,
      checkedInByName: null,
      ...overrides,
    };
  }

  function decide(overrides: Partial<DoorTicket> = {}, now = inWindow) {
    return decideCheckin({
      ticket: ticket(overrides),
      eventId: "event-1",
      opensAt,
      closesAt,
      now,
    });
  }

  it("admits a valid ticket inside the window", () => {
    const result = decide();

    expect(result.result).toBe("accepted");
    expect(result.message).toContain("Admitted: Thandi Mokoena, Standard");
  });

  it("refuses a second scan with the time and the name already recorded", () => {
    const result = decide({
      status: "used",
      checkedInAt: new Date("2026-11-21T17:40:00Z"),
      checkedInByName: "Sipho Dlamini",
    });

    expect(result.result).toBe("already_used");
    expect(result.message).toContain("by Sipho Dlamini");
    expect(result.message).toContain("The ticket was not changed.");
  });

  it("refuses a scan before the door opens", () => {
    const result = decide({}, new Date("2026-11-21T14:00:00Z"));

    expect(result.result).toBe("outside_window");
    expect(result.message).toContain("Scanning is closed for this event.");
  });

  it("refuses a cancelled ticket", () => {
    const result = decide({ status: "cancelled" });

    expect(result.result).toBe("cancelled");
    expect(result.message).toContain("cancelled");
  });

  it("names the event a ticket belongs to", () => {
    const result = decide({ eventId: "event-2", eventTitle: "Campus Cup" });

    expect(result.result).toBe("wrong_event");
    expect(result.message).toContain("Campus Cup");
  });
});

import { beforeEach, describe, expect, it } from "vitest";

import { scanTicket } from "@/lib/checkin";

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

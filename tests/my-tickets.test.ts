import { beforeEach, describe, expect, it } from "vitest";

import { listMyTickets } from "@/lib/tickets";

import { makeEvent, makeTicket, makeType, makeUser, resetDb } from "./helpers";

const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  await resetDb();
});

describe("my tickets (US-10)", () => {
  it("returns only the tickets the signed-in user holds", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const someoneElse = await makeUser("attendee");
    const event = await makeEvent(organiser, { status: "published" });
    const type = await makeType(event.id, { quantity: 10 });

    const mine = await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
    });
    await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: someoneElse.id,
    });

    const tickets = await listMyTickets(attendee);
    expect(tickets.map((ticket) => ticket.id)).toEqual([mine.id]);
  });

  it("does not give an organiser the tickets bought by other people", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, { status: "published" });
    const type = await makeType(event.id, { quantity: 10 });
    await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
    });

    // The organiser owns the event and can still see none of its tickets here.
    expect(await listMyTickets(organiser)).toEqual([]);
  });

  it("keeps used and cancelled tickets in the list", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, { status: "published" });
    const type = await makeType(event.id, { quantity: 10 });

    await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
      status: "cancelled",
    });
    await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
      status: "used",
    });

    const statuses = (await listMyTickets(attendee)).map(
      (ticket) => ticket.status,
    );
    expect(statuses).toEqual(["cancelled", "used"]);
  });

  it("orders by the event start, soonest first", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const later = await makeEvent(organiser, {
      status: "published",
      startsAt: new Date(Date.now() + 20 * DAY),
    });
    const sooner = await makeEvent(organiser, {
      status: "published",
      startsAt: new Date(Date.now() + 5 * DAY),
    });
    const laterType = await makeType(later.id, { quantity: 5 });
    const soonerType = await makeType(sooner.id, { quantity: 5 });

    await makeTicket({
      eventId: later.id,
      ticketTypeId: laterType.id,
      attendeeId: attendee.id,
    });
    await makeTicket({
      eventId: sooner.id,
      ticketTypeId: soonerType.id,
      attendeeId: attendee.id,
    });

    const tickets = await listMyTickets(attendee);
    expect(tickets.map((ticket) => ticket.event.id)).toEqual([
      sooner.id,
      later.id,
    ]);
  });
});

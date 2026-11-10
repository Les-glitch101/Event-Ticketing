import { beforeEach, describe, expect, it } from "vitest";

import { bookTickets } from "@/lib/booking";
import { cancelMyTicket } from "@/lib/cancellation";

import { makeEvent, makeTicket, makeType, makeUser, prisma, resetDb } from "./helpers";

const HOUR = 60 * 60 * 1000;

beforeEach(async () => {
  await resetDb();
});

async function fixture(startsInHours: number, status = "valid") {
  const organiser = await makeUser("organiser");
  const attendee = await makeUser("attendee");
  const event = await makeEvent(organiser, {
    status: "published",
    startsAt: new Date(Date.now() + startsInHours * HOUR),
  });
  const type = await makeType(event.id, { quantity: 1 });
  const ticket = await makeTicket({
    eventId: event.id,
    ticketTypeId: type.id,
    attendeeId: attendee.id,
    status,
  });

  return { organiser, attendee, event, type, ticket };
}

describe("cancellation (US-11, BR-05, BR-06)", () => {
  it("cancels a valid ticket well before the window closes", async () => {
    const { attendee, ticket } = await fixture(72);

    const result = await cancelMyTicket(attendee, ticket.id);
    expect(result.code).toBe(ticket.code);

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    // The row stays, only the status changes.
    expect(after?.status).toBe("cancelled");
  });

  it("returns the seat, so someone else can book it", async () => {
    const { attendee, event, type, ticket } = await fixture(72);
    const someoneElse = await makeUser("attendee");

    await cancelMyTicket(attendee, ticket.id);

    // One seat, one ticket: this only works because the cancelled ticket no
    // longer counts against the seat.
    const tickets = await bookTickets(someoneElse, event.id, type.id, 1);
    expect(tickets).toHaveLength(1);
    expect(await prisma.ticket.count({ where: { eventId: event.id } })).toBe(2);
  });

  it("refuses inside 48 hours and names the closing time", async () => {
    const { attendee, ticket } = await fixture(47);

    await expect(cancelMyTicket(attendee, ticket.id)).rejects.toThrow(
      /Cancellation closed at \d{2}:\d{2} on \d{1,2} \w+\./,
    );

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.status).toBe("valid");
  });

  it("refuses a ticket belonging to someone else", async () => {
    const { ticket } = await fixture(72);
    const other = await makeUser("attendee");

    await expect(cancelMyTicket(other, ticket.id)).rejects.toThrow(
      /not yours to cancel/,
    );

    const after = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(after?.status).toBe("valid");
  });

  it("refuses a ticket that has already been used", async () => {
    const { attendee, ticket } = await fixture(72, "used");

    await expect(cancelMyTicket(attendee, ticket.id)).rejects.toThrow(
      /already been used at the door/,
    );
  });

  it("treats a second cancel as done rather than as an error", async () => {
    const { attendee, ticket } = await fixture(72);

    await cancelMyTicket(attendee, ticket.id);
    await expect(cancelMyTicket(attendee, ticket.id)).resolves.toEqual({
      code: ticket.code,
    });
  });
});

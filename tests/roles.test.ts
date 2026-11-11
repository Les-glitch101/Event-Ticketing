import { beforeEach, describe, expect, it } from "vitest";

import { bookTickets } from "@/lib/booking";
import { scanTicket } from "@/lib/checkin";
import { eventDashboard } from "@/lib/dashboard";
import { createEvent, listMyEvents } from "@/lib/events";
import { listMyTickets } from "@/lib/tickets";

import {
  makeEvent,
  makeTicket,
  makeType,
  makeUser,
  prisma,
  resetDb,
} from "./helpers";

const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  await resetDb();
});

const newEvent = {
  title: "A new event",
  venue: "A venue",
  description: null,
  startsAt: new Date(Date.now() + 7 * DAY),
  endsAt: new Date(Date.now() + 7 * DAY + 2 * 60 * 60 * 1000),
  capacity: 20,
};

describe("attendees are kept out of organiser and admin work", () => {
  it("cannot create an event", async () => {
    const attendee = await makeUser("attendee");

    await expect(createEvent(attendee, newEvent)).rejects.toThrow(
      /Only organisers/,
    );
    expect(await prisma.event.count()).toBe(0);
  });

  it("cannot open a check-in page's data, even for a published event", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, { status: "published" });

    await expect(scanTicket(attendee, event.id, "TIX7K4M9Q2XR")).rejects.toThrow(
      /does not exist/,
    );
  });

  it("cannot read a dashboard", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, { status: "published" });

    await expect(eventDashboard(attendee, event.id)).rejects.toThrow(
      /does not exist/,
    );
  });

  it("has no events in the organiser list", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    await makeEvent(organiser, { status: "published" });

    expect(await listMyEvents(attendee)).toEqual([]);
  });
});

// The plan's role table gives an organiser "everything an attendee can", and
// US-10 says an organiser looking at the ticket list sees only the tickets they
// bought themselves. Booking is therefore in scope for organisers, and these
// tests hold that decision rather than leaving it to whoever reads the form next.
describe("organisers and admins may buy tickets", () => {
  it("lets an organiser book on another organiser's event", async () => {
    const seller = await makeUser("organiser");
    const buyer = await makeUser("organiser");
    const event = await makeEvent(seller, { status: "published" });
    const type = await makeType(event.id, { quantity: 5 });

    const [ticket] = await bookTickets(buyer, event.id, type.id, 1);

    const row = await prisma.ticket.findUnique({ where: { id: ticket.id } });
    expect(row?.attendeeId).toBe(buyer.id);
    expect((await listMyTickets(buyer)).map((item) => item.code)).toEqual([
      ticket.code,
    ]);
    // The organiser selling the tickets does not inherit them.
    expect(await listMyTickets(seller)).toEqual([]);
  });

  it("lets an admin book like anyone signed in", async () => {
    const organiser = await makeUser("organiser");
    const admin = await makeUser("admin");
    const event = await makeEvent(organiser, { status: "published" });
    const type = await makeType(event.id, { quantity: 5 });

    const [ticket] = await bookTickets(admin, event.id, type.id, 1);
    const row = await prisma.ticket.findUnique({ where: { id: ticket.id } });

    expect(row?.attendeeId).toBe(admin.id);
  });
});

describe("the holder sees only their own ticket", () => {
  it("keeps one attendee's ticket out of another attendee's list", async () => {
    const organiser = await makeUser("organiser");
    const holder = await makeUser("attendee");
    const other = await makeUser("attendee");
    const event = await makeEvent(organiser, { status: "published" });
    const type = await makeType(event.id, { quantity: 5 });
    await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: holder.id,
    });

    expect(await listMyTickets(other)).toEqual([]);
    expect(await listMyTickets(holder)).toHaveLength(1);
  });
});

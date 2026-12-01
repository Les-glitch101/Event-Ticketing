import { beforeEach, describe, expect, it } from "vitest";

import { reserveTickets } from "@/lib/booking";
import { scanTicket } from "@/lib/checkin";
import { eventDashboard } from "@/lib/dashboard";
import {
  cancelEvent,
  createEvent,
  listMyEvents,
  publishEvent,
  updateEvent,
} from "@/lib/events";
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
  location: "1 Test Street, Braamfontein",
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

// An admin oversees the accounts and reads every event; running one is the
// organiser's work. The rule is in the writers, so a form posted by hand gets
// the same answer as a button that is not on the page.
describe("an admin oversees events and does not run them", () => {
  it("cannot create an event", async () => {
    const admin = await makeUser("admin");

    await expect(createEvent(admin, newEvent)).rejects.toThrow(
      /Admin accounts oversee events/,
    );
    expect(await prisma.event.count()).toBe(0);
  });

  it("cannot change, publish or cancel an organiser's event", async () => {
    const organiser = await makeUser("organiser");
    const admin = await makeUser("admin");
    const event = await makeEvent(organiser, { status: "draft" });

    await expect(updateEvent(admin, event.id, newEvent)).rejects.toThrow(
      /Admin accounts oversee events/,
    );
    await expect(publishEvent(admin, event.id)).rejects.toThrow(
      /Admin accounts oversee events/,
    );
    await expect(cancelEvent(admin, event.id)).rejects.toThrow(
      /Admin accounts oversee events/,
    );

    const after = await prisma.event.findUnique({ where: { id: event.id } });
    expect(after?.title).toBe(event.title);
    expect(after?.status).toBe("draft");
  });

  it("can still read every event's dashboard", async () => {
    const organiser = await makeUser("organiser");
    const admin = await makeUser("admin");
    const event = await makeEvent(organiser, { status: "published" });

    const data = await eventDashboard(admin, event.id);
    expect(data.event.id).toBe(event.id);
  });
});

// The brief gives reserving to attendees. An organiser creates the event and an
// admin runs the accounts, so neither buys a seat; the rule refuses them rather
// than relying on the booking form being absent.
describe("reserving is an attendee action", () => {
  it("refuses an organiser, even on another organiser's event", async () => {
    const seller = await makeUser("organiser");
    const buyer = await makeUser("organiser");
    const event = await makeEvent(seller, { status: "published" });
    const type = await makeType(event.id, { quantity: 5 });

    await expect(reserveTickets(buyer, event.id, type.id, 1)).rejects.toThrow(
      /Only attendees/,
    );
    expect(await prisma.ticket.count()).toBe(0);
  });

  it("refuses an admin", async () => {
    const organiser = await makeUser("organiser");
    const admin = await makeUser("admin");
    const event = await makeEvent(organiser, { status: "published" });
    const type = await makeType(event.id, { quantity: 5 });

    await expect(reserveTickets(admin, event.id, type.id, 1)).rejects.toThrow(
      /Only attendees/,
    );
    expect(await prisma.ticket.count()).toBe(0);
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

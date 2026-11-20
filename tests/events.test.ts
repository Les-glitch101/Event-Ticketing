import { beforeEach, describe, expect, it } from "vitest";

import {
  addTicketType,
  findOwnedEvent,
  RuleError,
  listMyEvents,
  publishBlockers,
  publishEvent,
  removeTicketType,
  updateEvent,
  updateTicketType,
} from "@/lib/events";
import {
  makeEvent,
  makeTicket,
  makeType,
  makeUser,
  prisma,
  resetDb,
} from "./helpers";

const HOUR = 60 * 60 * 1000;

beforeEach(async () => {
  await resetDb();
});

describe("capacity rule (BR-02)", () => {
  it("refuses a ticket type that would take the event past capacity", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser, { capacity: 10 });

    await expect(
      addTicketType(organiser, event.id, {
        name: "Standard",
        priceCents: 12_000,
        quantity: 25,
      }),
    ).rejects.toThrow(/Only 10 of 10 seats are unallocated/);

    // The refusal has to leave nothing behind.
    expect(await countTypes(event.id)).toBe(0);
  });

  it("allows a type that fills exactly the seats that are left", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser, { capacity: 10 });

    await addTicketType(organiser, event.id, {
      name: "Standard",
      priceCents: 12_000,
      quantity: 6,
    });
    await addTicketType(organiser, event.id, {
      name: "Student",
      priceCents: 8_000,
      quantity: 4,
    });

    const types = await listTypes(event.id);
    expect(types.reduce((total, type) => total + type.quantity, 0)).toBe(10);
  });

  it("refuses any new type once every seat is allocated", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser, { capacity: 10 });
    await makeType(event.id, { name: "Standard", quantity: 10 });

    await expect(
      addTicketType(organiser, event.id, {
        name: "Student",
        priceCents: 8_000,
        quantity: 1,
      }),
    ).rejects.toThrow(/All 10 seats are already allocated/);
  });

  it("refuses a quantity below the tickets already issued on that type", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, { capacity: 10 });
    const type = await makeType(event.id, { quantity: 6 });

    await makeTicket({ eventId: event.id, ticketTypeId: type.id, attendeeId: attendee.id });
    await makeTicket({ eventId: event.id, ticketTypeId: type.id, attendeeId: attendee.id });

    await expect(
      updateTicketType(organiser, event.id, type.id, {
        name: type.name,
        priceCents: type.priceCents,
        quantity: 1,
      }),
    ).rejects.toThrow(/2 tickets have already been issued/);
  });

  it("counts only live tickets when deciding how low a quantity can go", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, { capacity: 10 });
    const type = await makeType(event.id, { quantity: 6 });

    // Cancelled tickets return their seat, so they must not block the change.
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
      status: "cancelled",
    });

    await updateTicketType(organiser, event.id, type.id, {
      name: type.name,
      priceCents: type.priceCents,
      quantity: 1,
    });

    const [row] = await listTypes(event.id);
    expect(row.quantity).toBe(1);
  });

  it("refuses a capacity below the seats already allocated to types", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser, { capacity: 20 });
    await makeType(event.id, { quantity: 15 });

    await expect(
      updateEvent(organiser, event.id, {
        title: event.title,
        venue: event.venue,
        description: null,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        capacity: 10,
      }),
    ).rejects.toThrow(/15 seats are already allocated to ticket types/);
  });

  it("cannot over-allocate when a capacity change and a quantity change land together", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser, { capacity: 10 });
    await makeType(event.id, { name: "Standard", quantity: 4 });
    const student = await makeType(event.id, { name: "Student", quantity: 4 });

    // Each change is valid against the seats as they were: 8 allocated fits in
    // the old 10, and 4 + 6 fits too. Together they would allocate 10 seats on
    // an 8-seat event, so whichever runs second has to refuse.
    const results = await Promise.allSettled([
      updateEvent(organiser, event.id, {
        title: event.title,
        venue: event.venue,
        description: null,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        capacity: 8,
      }),
      updateTicketType(organiser, event.id, student.id, {
        name: student.name,
        priceCents: student.priceCents,
        quantity: 6,
      }),
    ]);

    for (const result of results) {
      if (result.status === "rejected") {
        expect(result.reason).toBeInstanceOf(RuleError);
      }
    }
    expect(results.some((result) => result.status === "fulfilled")).toBe(true);

    const types = await listTypes(event.id);
    const allocated = types.reduce((total, type) => total + type.quantity, 0);
    const after = await findOwnedEvent(organiser, event.id);
    expect(allocated).toBeLessThanOrEqual(after!.capacity);
  });

  it("refuses to remove a type that has tickets against it, cancelled ones included", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, { capacity: 10 });
    const type = await makeType(event.id, { name: "Standard", quantity: 4 });

    await makeTicket({
      eventId: event.id,
      ticketTypeId: type.id,
      attendeeId: attendee.id,
      status: "cancelled",
    });

    await expect(removeTicketType(organiser, event.id, type.id)).rejects.toThrow(
      /has 1 ticket against it/,
    );
    expect(await countTypes(event.id)).toBe(1);
  });
});

describe("organiser ownership (BR-12)", () => {
  it("does not find another organiser's event", async () => {
    const owner = await makeUser("organiser");
    const other = await makeUser("organiser");
    const event = await makeEvent(owner);

    expect(await findOwnedEvent(other, event.id)).toBeNull();
    expect(await findOwnedEvent(owner, event.id)).not.toBeNull();
  });

  it("lists only the events the organiser owns", async () => {
    const owner = await makeUser("organiser");
    const other = await makeUser("organiser");
    const mine = await makeEvent(owner, { title: "Mine" });
    await makeEvent(other, { title: "Theirs" });

    const events = await listMyEvents(owner);
    expect(events.map((event) => event.id)).toEqual([mine.id]);
  });

  it("refuses to add a ticket type to another organiser's event", async () => {
    const owner = await makeUser("organiser");
    const other = await makeUser("organiser");
    const event = await makeEvent(owner, { capacity: 10 });

    await expect(
      addTicketType(other, event.id, {
        name: "Sneaky",
        priceCents: 100,
        quantity: 1,
      }),
    ).rejects.toThrow(/That event does not exist/);

    expect(await countTypes(event.id)).toBe(0);
  });

  it("lets an admin see and edit any event", async () => {
    const owner = await makeUser("organiser");
    const admin = await makeUser("admin");
    const event = await makeEvent(owner, { capacity: 10 });

    expect(await findOwnedEvent(admin, event.id)).not.toBeNull();

    await updateEvent(admin, event.id, {
      title: "Renamed by the admin",
      venue: event.venue,
      description: null,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      capacity: event.capacity,
    });

    const after = await findOwnedEvent(admin, event.id);
    expect(after?.title).toBe("Renamed by the admin");
  });
});

describe("publishing (US-05)", () => {
  it("lists what a draft is missing before it can be published", async () => {
    const startsAt = new Date(Date.now() + 7 * 24 * HOUR);

    expect(
      publishBlockers({ startsAt, status: "draft", ticketTypes: [] }),
    ).toEqual(["Add at least one ticket type, or there is nothing to sell."]);

    expect(
      publishBlockers({
        startsAt,
        status: "draft",
        ticketTypes: [{ quantity: 0 }],
      }),
    ).toContain("Every ticket type has zero seats.");

    expect(
      publishBlockers({
        startsAt: new Date(Date.now() - HOUR),
        status: "draft",
        ticketTypes: [{ quantity: 5 }],
      }),
    ).toContain(
      "The start time has already passed. Move the event forward before publishing it.",
    );

    expect(
      publishBlockers({ startsAt, status: "draft", ticketTypes: [{ quantity: 5 }] }),
    ).toEqual([]);
  });

  it("refuses to publish a draft with no ticket types", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser, { capacity: 10 });

    await expect(publishEvent(organiser, event.id)).rejects.toThrow(
      /Add at least one ticket type/,
    );

    const after = await findOwnedEvent(organiser, event.id);
    expect(after?.status).toBe("draft");
  });

  it("refuses to publish an event whose start time has passed", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser, {
      capacity: 10,
      startsAt: new Date(Date.now() - 2 * HOUR),
    });
    await makeType(event.id, { quantity: 5 });

    await expect(publishEvent(organiser, event.id)).rejects.toThrow(
      /start time has already passed/,
    );
  });

  it("publishes a complete draft", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser, { capacity: 10 });
    await makeType(event.id, { quantity: 5 });

    await publishEvent(organiser, event.id);

    const after = await findOwnedEvent(organiser, event.id);
    expect(after?.status).toBe("published");

    // Publishing twice is a no-op, not an error: the second tab may be stale.
    await expect(publishEvent(organiser, event.id)).resolves.toBe(event.id);
  });

  it("refuses to publish a cancelled event", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser, {
      capacity: 10,
      status: "cancelled",
    });
    await makeType(event.id, { quantity: 5 });

    await expect(publishEvent(organiser, event.id)).rejects.toThrow(
      /A cancelled event cannot be published/,
    );
  });
});

function countTypes(eventId: string) {
  return prisma.ticketType.count({ where: { eventId } });
}

function listTypes(eventId: string) {
  return prisma.ticketType.findMany({
    where: { eventId },
    orderBy: { name: "asc" },
  });
}

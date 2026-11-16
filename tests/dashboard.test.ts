import { beforeEach, describe, expect, it } from "vitest";

import { eventDashboard } from "@/lib/dashboard";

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

// Two types, one price each, so revenue can be checked by hand:
// Standard R120 (12000c), Student R80 (8000c).
async function setup() {
  const organiser = await makeUser("organiser");
  const attendee = await makeUser("attendee");
  const event = await makeEvent(organiser, {
    status: "published",
    capacity: 10,
    startsAt: new Date(Date.now() + 3 * 24 * HOUR),
  });
  const standard = await makeType(event.id, {
    name: "Standard",
    priceCents: 12_000,
    quantity: 4,
  });
  const student = await makeType(event.id, {
    name: "Student",
    priceCents: 8_000,
    quantity: 3,
  });

  return { organiser, attendee, event, standard, student };
}

async function usedTicket(input: {
  eventId: string;
  ticketTypeId: string;
  attendeeId: string;
  scannerId: string;
  at: Date;
}) {
  const ticket = await makeTicket({
    eventId: input.eventId,
    ticketTypeId: input.ticketTypeId,
    attendeeId: input.attendeeId,
    status: "used",
  });
  await prisma.ticket.update({
    where: { id: ticket.id },
    data: { checkedInAt: input.at, checkedInById: input.scannerId },
  });
  return ticket;
}

describe("dashboard totals (US-20)", () => {
  it("counts sold, checked in and remaining across the event", async () => {
    const { organiser, attendee, event, standard, student } = await setup();
    const attendee2 = await makeUser("attendee");

    await makeTicket({ eventId: event.id, ticketTypeId: standard.id, attendeeId: attendee.id });
    await makeTicket({ eventId: event.id, ticketTypeId: standard.id, attendeeId: attendee.id });
    await makeTicket({ eventId: event.id, ticketTypeId: student.id, attendeeId: attendee.id });
    await usedTicket({
      eventId: event.id,
      ticketTypeId: standard.id,
      attendeeId: attendee2.id,
      scannerId: organiser.id,
      at: new Date(),
    });
    await makeTicket({
      eventId: event.id,
      ticketTypeId: standard.id,
      attendeeId: attendee.id,
      status: "cancelled",
    });

    const data = await eventDashboard(organiser, event.id);

    expect(data.sold).toBe(4);
    expect(data.checkedIn).toBe(1);
    expect(data.remaining).toBe(6);
    expect(data.cancelled).toBe(1);
  });

  it("adds revenue from valid and used tickets at the type's price", async () => {
    const { organiser, attendee, event, standard, student } = await setup();

    await makeTicket({ eventId: event.id, ticketTypeId: standard.id, attendeeId: attendee.id });
    await makeTicket({ eventId: event.id, ticketTypeId: standard.id, attendeeId: attendee.id });
    await makeTicket({ eventId: event.id, ticketTypeId: standard.id, attendeeId: attendee.id });
    await makeTicket({ eventId: event.id, ticketTypeId: student.id, attendeeId: attendee.id });

    const data = await eventDashboard(organiser, event.id);
    // 3 × R120 + 1 × R80
    expect(data.revenueCents).toBe(44_000);
  });

  it("breaks the numbers down per ticket type", async () => {
    const { organiser, attendee, event, standard, student } = await setup();
    const attendee2 = await makeUser("attendee");
    const attendee3 = await makeUser("attendee");

    await makeTicket({ eventId: event.id, ticketTypeId: standard.id, attendeeId: attendee.id });
    await makeTicket({ eventId: event.id, ticketTypeId: standard.id, attendeeId: attendee.id });
    await usedTicket({
      eventId: event.id,
      ticketTypeId: standard.id,
      attendeeId: attendee2.id,
      scannerId: organiser.id,
      at: new Date(),
    });
    await makeTicket({ eventId: event.id, ticketTypeId: student.id, attendeeId: attendee3.id });

    const data = await eventDashboard(organiser, event.id);
    const byName = new Map(data.types.map((type) => [type.name, type]));

    expect(byName.get("Standard")).toMatchObject({
      sold: 3,
      checkedIn: 1,
      quantity: 4,
      left: 1,
      revenueCents: 36_000,
    });
    expect(byName.get("Student")).toMatchObject({
      sold: 1,
      checkedIn: 0,
      quantity: 3,
      left: 2,
      revenueCents: 8_000,
    });
  });

  it("keeps cancelled tickets out of sold and revenue, and counts them apart", async () => {
    const { organiser, attendee, event, standard } = await setup();

    await makeTicket({
      eventId: event.id,
      ticketTypeId: standard.id,
      attendeeId: attendee.id,
      status: "cancelled",
    });
    await makeTicket({
      eventId: event.id,
      ticketTypeId: standard.id,
      attendeeId: attendee.id,
      status: "cancelled",
    });

    const data = await eventDashboard(organiser, event.id);

    expect(data.sold).toBe(0);
    expect(data.checkedIn).toBe(0);
    expect(data.revenueCents).toBe(0);
    expect(data.cancelled).toBe(2);
    expect(data.remaining).toBe(event.capacity);
  });

  it("returns zeros for an event with no ticket types or tickets", async () => {
    const organiser = await makeUser("organiser");
    const event = await makeEvent(organiser, { status: "draft", capacity: 25 });

    const data = await eventDashboard(organiser, event.id);

    expect(data).toMatchObject({
      sold: 0,
      checkedIn: 0,
      remaining: 25,
      revenueCents: 0,
      cancelled: 0,
      recent: [],
      types: [],
    });
  });
});

describe("recent check-ins (US-21)", () => {
  it("lists accepted scans newest first with attendee, type and scanner", async () => {
    const { organiser, attendee, event, standard, student } = await setup();
    const early = new Date("2026-11-21T17:20:00.000Z");
    const late = new Date("2026-11-21T17:40:00.000Z");

    const first = await usedTicket({
      eventId: event.id,
      ticketTypeId: standard.id,
      attendeeId: attendee.id,
      scannerId: organiser.id,
      at: early,
    });
    const second = await usedTicket({
      eventId: event.id,
      ticketTypeId: student.id,
      attendeeId: attendee.id,
      scannerId: organiser.id,
      at: late,
    });

    await prisma.checkIn.create({
      data: { ticketId: first.id, scannedById: organiser.id, result: "accepted", scannedAt: early },
    });
    await prisma.checkIn.create({
      data: { ticketId: second.id, scannedById: organiser.id, result: "accepted", scannedAt: late },
    });

    const data = await eventDashboard(organiser, event.id);

    expect(data.recent).toHaveLength(2);
    expect(data.recent[0].scannedAt.getTime()).toBe(late.getTime());
    expect(data.recent[0].typeName).toBe("Student");
    expect(data.recent[1].scannedAt.getTime()).toBe(early.getTime());
    expect(data.recent[1].typeName).toBe("Standard");
    expect(data.recent[0].attendeeName).toBe(attendee.name);
    expect(data.recent[0].scannerName).toBe(organiser.name);
  });

  it("leaves refused scans out of the list", async () => {
    const { organiser, attendee, event, standard } = await setup();
    const at = new Date();
    const ticket = await usedTicket({
      eventId: event.id,
      ticketTypeId: standard.id,
      attendeeId: attendee.id,
      scannerId: organiser.id,
      at,
    });

    await prisma.checkIn.create({
      data: { ticketId: ticket.id, scannedById: organiser.id, result: "accepted", scannedAt: at },
    });
    await prisma.checkIn.create({
      data: {
        ticketId: ticket.id,
        scannedById: organiser.id,
        result: "already_used",
        scannedAt: new Date(at.getTime() + 60_000),
      },
    });

    const data = await eventDashboard(organiser, event.id);
    expect(data.recent).toHaveLength(1);
  });

  it("shows at most twenty scans", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const event = await makeEvent(organiser, {
      status: "published",
      capacity: 40,
      startsAt: new Date(Date.now() + 3 * 24 * HOUR),
    });
    const type = await makeType(event.id, { name: "General", priceCents: 1000, quantity: 40 });
    const start = Date.now();

    for (let i = 0; i < 22; i += 1) {
      const at = new Date(start + i * 60_000);
      const ticket = await usedTicket({
        eventId: event.id,
        ticketTypeId: type.id,
        attendeeId: attendee.id,
        scannerId: organiser.id,
        at,
      });
      await prisma.checkIn.create({
        data: { ticketId: ticket.id, scannedById: organiser.id, result: "accepted", scannedAt: at },
      });
    }

    const data = await eventDashboard(organiser, event.id);
    expect(data.recent).toHaveLength(20);
    expect(data.recent[0].scannedAt.getTime()).toBe(start + 21 * 60_000);
    expect(data.recent[19].scannedAt.getTime()).toBe(start + 2 * 60_000);
  });
});

describe("who can read a dashboard (BR-12)", () => {
  it("refuses another organiser's event", async () => {
    const { event } = await setup();
    const other = await makeUser("organiser");

    await expect(eventDashboard(other, event.id)).rejects.toThrow(
      /does not exist/,
    );
  });

  it("lets an admin read any event", async () => {
    const { organiser, attendee, event, standard } = await setup();
    await makeTicket({ eventId: event.id, ticketTypeId: standard.id, attendeeId: attendee.id });
    const admin = await makeUser("admin");

    const data = await eventDashboard(admin, event.id);
    expect(data.sold).toBe(1);
    expect(organiser.id).toBe(event.organiserId);
  });
});

describe("discounted revenue", () => {
  it("adds what was actually paid, not the list price", async () => {
    const { organiser, attendee, event, standard } = await setup();

    await makeTicket({
      eventId: event.id,
      ticketTypeId: standard.id,
      attendeeId: attendee.id,
      pricePaidCents: 9_600,
    });
    await makeTicket({
      eventId: event.id,
      ticketTypeId: standard.id,
      attendeeId: attendee.id,
      pricePaidCents: 12_000,
    });

    const data = await eventDashboard(organiser, event.id);
    const byName = new Map(data.types.map((type) => [type.name, type]));

    expect(data.revenueCents).toBe(21_600);
    expect(byName.get("Standard")?.revenueCents).toBe(21_600);
    expect(byName.get("Standard")?.priceCents).toBe(12_000);
  });
});

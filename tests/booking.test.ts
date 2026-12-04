import { beforeEach, describe, expect, it } from "vitest";


import {
  bookAndPay,
  makeEvent,
  makeTicket,
  makeType,
  makeUser,
  prisma,
  resetDb,
} from "./helpers";

beforeEach(async () => {
  await resetDb();
});

// Most tests want a published event that has not started, because those are the
// only events on sale.
async function onSaleEvent(capacity = 10) {
  const organiser = await makeUser("organiser");
  const event = await makeEvent(organiser, { capacity, status: "published" });
  return { organiser, event };
}

function countTickets(eventId: string) {
  return prisma.ticket.count({ where: { eventId } });
}

describe("booking (BR-03, BR-04)", () => {
  it("issues a ticket and takes a seat", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent();
    const type = await makeType(event.id, { name: "Standard", quantity: 5 });

    const tickets = await bookAndPay(attendee, event.id, type.id, 1);

    expect(tickets).toHaveLength(1);
    expect(tickets[0].code).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){5}-[0-9A-Z]{2}$/);

    const [row] = await prisma.ticket.findMany({ where: { eventId: event.id } });
    expect(row.attendeeId).toBe(attendee.id);
    expect(row.ticketTypeId).toBe(type.id);
    expect(row.status).toBe("valid");
  });

  it("issues several tickets of one type in a single booking", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent();
    const type = await makeType(event.id, { quantity: 10 });

    const tickets = await bookAndPay(attendee, event.id, type.id, 3);

    expect(tickets).toHaveLength(3);
    const codes = new Set(tickets.map((ticket) => ticket.code));
    expect(codes.size).toBe(3);
    expect(await countTickets(event.id)).toBe(3);
  });

  it("refuses more than the seats left and writes nothing", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent();
    const type = await makeType(event.id, { name: "Student", quantity: 2 });

    await expect(bookAndPay(attendee, event.id, type.id, 3)).rejects.toThrow(
      /Only 2 tickets are left on Student/,
    );

    // The refusal has to roll the whole booking back, not issue two of three.
    expect(await countTickets(event.id)).toBe(0);
  });

  it("sells the last seat, then reports the type sold out", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent();
    const type = await makeType(event.id, { quantity: 1 });

    await bookAndPay(attendee, event.id, type.id, 1);

    await expect(bookAndPay(attendee, event.id, type.id, 1)).rejects.toThrow(
      /This ticket type just sold out/,
    );
    expect(await countTickets(event.id)).toBe(1);
  });

  it("refuses more than six tickets in one booking", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent();
    const type = await makeType(event.id, { quantity: 20 });

    await expect(bookAndPay(attendee, event.id, type.id, 7)).rejects.toThrow(
      /limited to 6 tickets/,
    );
    expect(await countTickets(event.id)).toBe(0);
  });

  it("refuses an event that is not on sale", async () => {
    const attendee = await makeUser("attendee");
    const organiser = await makeUser("organiser");
    const draft = await makeEvent(organiser, { status: "draft" });
    const type = await makeType(draft.id, { quantity: 5 });

    await expect(bookAndPay(attendee, draft.id, type.id, 1)).rejects.toThrow(
      /not on sale/,
    );
    expect(await countTickets(draft.id)).toBe(0);
  });

  it("refuses a ticket type that belongs to another event", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent();
    const other = await makeEvent(await makeUser("organiser"), {
      status: "published",
    });
    const foreign = await makeType(other.id, { quantity: 5 });

    await expect(
      bookAndPay(attendee, event.id, foreign.id, 1),
    ).rejects.toThrow(/not on this event/);
    expect(await countTickets(event.id)).toBe(0);
  });

  it("stops when the event itself is full, whatever the type says", async () => {
    const attendee = await makeUser("attendee");
    const early = await makeUser("attendee");
    const { event } = await onSaleEvent(3);
    // More seats on the type than the event can hold, which the organiser rules
    // prevent; the event-level check is the backstop for data that got in
    // another way.
    const type = await makeType(event.id, { quantity: 5 });

    for (let issued = 0; issued < 3; issued += 1) {
      await makeTicket({ eventId: event.id, ticketTypeId: type.id, attendeeId: early.id });
    }

    await expect(bookAndPay(attendee, event.id, type.id, 1)).rejects.toThrow(
      /This event just sold out/,
    );
    expect(await countTickets(event.id)).toBe(3);
  });

  it("returns the seat when a ticket is cancelled", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent();
    const type = await makeType(event.id, { quantity: 1 });

    const [ticket] = await bookAndPay(attendee, event.id, type.id, 1);
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: { status: "cancelled" },
    });

    const [again] = await bookAndPay(attendee, event.id, type.id, 1);
    expect(again.code).not.toBe(ticket.code);
    expect(await countTickets(event.id)).toBe(2);
  });
});

describe("discount codes at checkout", () => {
  async function codeFor(
    eventId: string,
    input: Partial<{
      code: string;
      kind: string;
      value: number;
      maxUses: number | null;
      usedCount: number;
      isActive: boolean;
      expiresAt: Date | null;
    }> = {},
  ) {
    return prisma.discountCode.create({
      data: {
        eventId,
        code: input.code ?? "STUDENT20",
        kind: input.kind ?? "percent",
        value: input.value ?? 20,
        maxUses: input.maxUses ?? null,
        usedCount: input.usedCount ?? 0,
        isActive: input.isActive ?? true,
        expiresAt: input.expiresAt ?? null,
      },
    });
  }

  it("applies a percentage to every ticket and records what was paid", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent();
    const type = await makeType(event.id, { quantity: 5, priceCents: 12_000 });
    const code = await codeFor(event.id);

    await bookAndPay(attendee, event.id, type.id, 2, "student20");

    const rows = await prisma.ticket.findMany({ where: { eventId: event.id } });
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.pricePaidCents).toBe(9_600);
      expect(row.discountCodeId).toBe(code.id);
    }

    const stored = await prisma.discountCode.findUnique({
      where: { id: code.id },
      select: { usedCount: true },
    });
    // One booking is one use, even though it bought two seats.
    expect(stored?.usedCount).toBe(1);
  });

  it("subtracts a rand amount and never goes below zero", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent();
    const type = await makeType(event.id, { quantity: 3, priceCents: 8_000 });
    await codeFor(event.id, {
      code: "BIGSAVER",
      kind: "amount",
      value: 10_000,
    });

    await bookAndPay(attendee, event.id, type.id, 1, "BIGSAVER");

    const [row] = await prisma.ticket.findMany({ where: { eventId: event.id } });
    expect(row.pricePaidCents).toBe(0);
  });

  it("keeps the list price when no code is used", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent();
    const type = await makeType(event.id, { quantity: 3, priceCents: 12_000 });

    await bookAndPay(attendee, event.id, type.id, 1);

    const [row] = await prisma.ticket.findMany({ where: { eventId: event.id } });
    expect(row.pricePaidCents).toBe(12_000);
    expect(row.discountCodeId).toBeNull();
  });

  it("refuses a code from another event and writes nothing", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent();
    const type = await makeType(event.id, { quantity: 5 });
    const other = await makeEvent(await makeUser("organiser"), {
      status: "published",
    });
    await codeFor(other.id, { code: "FOREIGN" });

    await expect(
      bookAndPay(attendee, event.id, type.id, 1, "FOREIGN"),
    ).rejects.toThrow(/not a valid code/);
    expect(await countTickets(event.id)).toBe(0);
  });

  it("refuses codes that are off, expired or used up", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent();
    const type = await makeType(event.id, { quantity: 5 });
    await codeFor(event.id, { code: "OFF", isActive: false });
    await codeFor(event.id, {
      code: "OLD",
      expiresAt: new Date(Date.now() - 60_000),
    });
    await codeFor(event.id, {
      code: "SPENT",
      maxUses: 1,
      usedCount: 1,
    });

    for (const code of ["OFF", "OLD", "SPENT"]) {
      await expect(
        bookAndPay(attendee, event.id, type.id, 1, code),
      ).rejects.toThrow(/switched off|expired|used up/);
    }
    expect(await countTickets(event.id)).toBe(0);
  });

  it("counts six seats under a five-use code as one booking", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent(20);
    const type = await makeType(event.id, { quantity: 20, priceCents: 10_000 });
    const code = await codeFor(event.id, { code: "BUNDLE", maxUses: 5 });

    const tickets = await bookAndPay(attendee, event.id, type.id, 6, "BUNDLE");

    expect(tickets).toHaveLength(6);
    const rows = await prisma.ticket.findMany({ where: { eventId: event.id } });
    expect(rows.every((row) => row.discountCodeId === code.id)).toBe(true);

    const stored = await prisma.discountCode.findUnique({
      where: { id: code.id },
      select: { usedCount: true },
    });
    // Six seats in one checkout spend one of the five uses, not six, so the
    // bundle is inside the limit even though it is bigger than the limit.
    expect(stored?.usedCount).toBe(1);

    // The other four uses still work, and the booking after them is refused.
    for (let booking = 0; booking < 4; booking += 1) {
      await bookAndPay(attendee, event.id, type.id, 1, "BUNDLE");
    }
    expect(
      await prisma.discountCode.findUnique({
        where: { id: code.id },
        select: { usedCount: true },
      }),
    ).toEqual({ usedCount: 5 });

    await expect(
      bookAndPay(attendee, event.id, type.id, 1, "BUNDLE"),
    ).rejects.toThrow(/used up/);
    expect(await countTickets(event.id)).toBe(10);
  });

  it("lets a limited code be spent only once", async () => {
    const attendee = await makeUser("attendee");
    const { event } = await onSaleEvent();
    const type = await makeType(event.id, { quantity: 10, priceCents: 10_000 });
    await codeFor(event.id, { code: "ONCE", maxUses: 1, value: 50 });

    await bookAndPay(attendee, event.id, type.id, 3, "ONCE");

    await expect(
      bookAndPay(attendee, event.id, type.id, 1, "ONCE"),
    ).rejects.toThrow(/used up/);
    expect(await countTickets(event.id)).toBe(3);
  });
});

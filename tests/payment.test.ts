import { beforeEach, describe, expect, it } from "vitest";

import {
  activeHoldsByType,
  findCheckout,
  findReceipt,
  MAX_ACTIVE_HOLDS,
  PAYMENT_RATE_LIMIT,
  payReservation,
  releaseReservation,
  RESERVATION_RATE_LIMIT,
  reserveTickets,
} from "@/lib/booking";

import { makeEvent, makeType, makeUser, prisma, resetDb } from "./helpers";

const PAYER = { bankName: "FNB", accountLast4: "1234" };

beforeEach(async () => {
  await resetDb();
});

async function onSale(quantity = 5, priceCents = 12_000) {
  const organiser = await makeUser("organiser");
  const attendee = await makeUser("attendee");
  const event = await makeEvent(organiser, { status: "published" });
  const type = await makeType(event.id, { quantity, priceCents });
  return { organiser, attendee, event, type };
}

function paymentFor(reference: string) {
  return prisma.payment.findUnique({ where: { reference } });
}

describe("reservation", () => {
  it("records a reference and a quote without issuing a ticket", async () => {
    const { attendee, event, type } = await onSale();

    const reserved = await reserveTickets(attendee, event.id, type.id, 2);

    expect(reserved.reference).toMatch(/^PAY-[0-9A-F]{10}$/);
    const payment = await paymentFor(reserved.reference);
    expect(payment).not.toBeNull();
    expect(payment?.status).toBe("pending");
    expect(payment?.quantity).toBe(2);
    expect(payment?.unitPriceCents).toBe(12_000);
    expect(payment?.totalCents).toBe(24_000);
    expect(payment?.paidAt).toBeNull();
    expect(await prisma.ticket.count()).toBe(0);
  });

  it("holds the seats against another reservation", async () => {
    const { attendee, event, type } = await onSale(2);
    const other = await makeUser("attendee");

    await reserveTickets(attendee, event.id, type.id, 1);

    await expect(
      reserveTickets(other, event.id, type.id, 2),
    ).rejects.toThrow(/Only 1 ticket is left/);
  });

  it("reports live holds for the event page and drops them at expiry", async () => {
    const { attendee, event, type } = await onSale(5);
    await reserveTickets(attendee, event.id, type.id, 2);

    expect((await activeHoldsByType(event.id)).get(type.id)).toBe(2);

    await prisma.payment.updateMany({
      where: { eventId: event.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    expect((await activeHoldsByType(event.id)).get(type.id)).toBeUndefined();
  });

  it("lets the hold expire so the seats can be reserved again", async () => {
    const { attendee, event, type } = await onSale(1);
    const other = await makeUser("attendee");
    const { reference } = await reserveTickets(attendee, event.id, type.id, 1);

    await prisma.payment.update({
      where: { reference },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const second = await reserveTickets(other, event.id, type.id, 1);
    expect(second.reference).not.toBe(reference);
  });
});

describe("unpaid holds", () => {
  it("caps active holds and frees a slot when one is released", async () => {
    const { attendee, event, type } = await onSale(10);
    const first = await reserveTickets(attendee, event.id, type.id, 1);
    await reserveTickets(attendee, event.id, type.id, 1);

    await expect(
      reserveTickets(attendee, event.id, type.id, 1),
    ).rejects.toThrow(
      new RegExp(`${MAX_ACTIVE_HOLDS} unpaid reservations`),
    );

    await releaseReservation(attendee, first.reference);
    await expect(
      reserveTickets(attendee, event.id, type.id, 1),
    ).resolves.toHaveProperty("reference");
  });

  it("does not count an expired hold against the cap", async () => {
    const { attendee, event, type } = await onSale(10);
    const first = await reserveTickets(attendee, event.id, type.id, 1);
    await reserveTickets(attendee, event.id, type.id, 1);

    await prisma.payment.update({
      where: { reference: first.reference },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    await expect(
      reserveTickets(attendee, event.id, type.id, 1),
    ).resolves.toHaveProperty("reference");
  });

  it("releases a pending hold immediately and leaves the payment closed", async () => {
    const { attendee, event, type } = await onSale(1);
    const other = await makeUser("attendee");
    const { reference } = await reserveTickets(attendee, event.id, type.id, 1);

    const released = await releaseReservation(attendee, reference);
    expect(released).toMatchObject({ eventId: event.id, released: true });
    expect((await paymentFor(reference))?.status).toBe("released");
    expect((await activeHoldsByType(event.id)).get(type.id)).toBeUndefined();

    // A second click is a no-op, and the seat is available to someone else.
    expect((await releaseReservation(attendee, reference)).released).toBe(false);
    await expect(
      reserveTickets(other, event.id, type.id, 1),
    ).resolves.toHaveProperty("reference");
  });

  it("scopes release to the holder and refuses a paid booking", async () => {
    const { attendee, event, type } = await onSale(1);
    const other = await makeUser("attendee");
    const { reference } = await reserveTickets(attendee, event.id, type.id, 1);

    await expect(releaseReservation(other, reference)).rejects.toThrow(
      /not found/,
    );
    await payReservation(attendee, reference, PAYER);
    await expect(releaseReservation(attendee, reference)).rejects.toThrow(
      /already paid/,
    );
  });
});

describe("request limits", () => {
  it("stops repeated reservation attempts", async () => {
    const attendee = await makeUser("attendee");

    for (let attempt = 0; attempt < RESERVATION_RATE_LIMIT; attempt += 1) {
      await expect(
        reserveTickets(attendee, "missing-event", "missing-type", 1),
      ).rejects.toThrow(/not on sale/);
    }

    await expect(
      reserveTickets(attendee, "missing-event", "missing-type", 1),
    ).rejects.toThrow(/Too many reservation attempts/);
  });

  it("stops repeated payment attempts", async () => {
    const attendee = await makeUser("attendee");

    for (let attempt = 0; attempt < PAYMENT_RATE_LIMIT; attempt += 1) {
      await expect(
        payReservation(attendee, `PAY-MISSING-${attempt}`, PAYER),
      ).rejects.toThrow(/not found/);
    }

    await expect(
      payReservation(attendee, "PAY-MISSING-AGAIN", PAYER),
    ).rejects.toThrow(/Too many payment attempts/);
  });
});

describe("simulated payment", () => {
  it("issues the tickets, records the reference and marks the payment paid", async () => {
    const { attendee, event, type } = await onSale();
    const { reference } = await reserveTickets(attendee, event.id, type.id, 2);

    const result = await payReservation(attendee, reference, PAYER);

    expect(result.alreadyPaid).toBe(false);
    expect(result.tickets).toHaveLength(2);

    const payment = await paymentFor(reference);
    expect(payment?.status).toBe("paid");
    // A simulated debit records the account it came from, not a card. Only
    // the last four digits are stored.
    expect(payment?.cardLast4).toBeNull();
    expect(payment?.bankName).toBe("FNB");
    expect(payment?.bankLast4).toBe("1234");
    expect(payment?.paidAt).toBeInstanceOf(Date);

    const tickets = await prisma.ticket.findMany({
      where: { paymentId: payment?.id },
    });
    expect(tickets).toHaveLength(2);
    expect(tickets.every((ticket) => ticket.pricePaidCents === 12_000)).toBe(
      true,
    );
    expect(tickets.every((ticket) => ticket.status === "valid")).toBe(true);
  });

  it("shows a receipt with the reference, total and tickets", async () => {
    const { attendee, event, type } = await onSale();
    const { reference } = await reserveTickets(attendee, event.id, type.id, 1);
    await payReservation(attendee, reference, PAYER);

    const receipt = await findReceipt(attendee, reference);
    expect(receipt?.reference).toBe(reference);
    expect(receipt?.totalCents).toBe(12_000);
    expect(receipt?.tickets).toHaveLength(1);
    expect(receipt?.event.id).toBe(event.id);
  });

  it("keeps another attendee out of the checkout and the receipt", async () => {
    const { attendee, event, type } = await onSale();
    const other = await makeUser("attendee");
    const { reference } = await reserveTickets(attendee, event.id, type.id, 1);

    expect(await findCheckout(other, reference)).toBeNull();
    expect(await findReceipt(other, reference)).toBeNull();
    await expect(payReservation(other, reference, PAYER)).rejects.toThrow(
      /not found/,
    );
    expect(await prisma.ticket.count()).toBe(0);
  });

  it("is idempotent, so a double submit does not issue more tickets", async () => {
    const { attendee, event, type } = await onSale();
    const { reference } = await reserveTickets(attendee, event.id, type.id, 2);

    const first = await payReservation(attendee, reference, PAYER);
    const second = await payReservation(attendee, reference, PAYER);

    expect(first.tickets).toHaveLength(2);
    expect(second.alreadyPaid).toBe(true);
    expect(second.tickets).toHaveLength(2);
    expect(await prisma.ticket.count()).toBe(2);
  });

  it("issues one set when several Pay posts arrive at the same moment", async () => {
    const { attendee, event, type } = await onSale();
    const { reference } = await reserveTickets(attendee, event.id, type.id, 2);

    const results = await Promise.allSettled([
      payReservation(attendee, reference, PAYER),
      payReservation(attendee, reference, PAYER),
      payReservation(attendee, reference, PAYER),
    ]);

    // Every post, including the losers, answers with the same paid tickets.
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    expect(fulfilled).toHaveLength(3);

    const rows = await prisma.ticket.findMany({
      where: { payment: { reference } },
      select: { id: true, code: true },
    });
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((row) => row.code)).size).toBe(2);
    expect((await paymentFor(reference))?.status).toBe("paid");

    // Every successful post sees the same two tickets, never a second set.
    for (const result of fulfilled) {
      if (result.status !== "fulfilled") {
        continue;
      }
      expect(new Set(result.value.tickets.map((ticket) => ticket.id))).toEqual(
        new Set(rows.map((row) => row.id)),
      );
    }
  });

  it("refuses a hold whose fifteen minutes have passed", async () => {
    const { attendee, event, type } = await onSale();
    const { reference } = await reserveTickets(attendee, event.id, type.id, 1);

    await prisma.payment.update({
      where: { reference },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    expect((await findCheckout(attendee, reference))?.status).toBe("expired");
    await expect(payReservation(attendee, reference, PAYER)).rejects.toThrow(
      /expired/,
    );
    expect(await prisma.ticket.count()).toBe(0);
    expect((await paymentFor(reference))?.status).toBe("expired");
  });
});

describe("discount codes with payment", () => {
  async function codeFor(
    eventId: string,
    input: { code?: string; maxUses?: number | null } = {},
  ) {
    return prisma.discountCode.create({
      data: {
        eventId,
        code: input.code ?? "STUDENT20",
        kind: "percent",
        value: 20,
        maxUses: input.maxUses ?? null,
      },
    });
  }

  it("claims a limited code only when the payment completes", async () => {
    const { attendee, event, type } = await onSale(5, 12_000);
    const code = await codeFor(event.id, { maxUses: 1 });

    const { reference } = await reserveTickets(
      attendee,
      event.id,
      type.id,
      2,
      "student20",
    );
    expect(
      (await prisma.discountCode.findUnique({ where: { id: code.id } }))
        ?.usedCount,
    ).toBe(0);
    expect((await paymentFor(reference))?.totalCents).toBe(19_200);

    await payReservation(attendee, reference, PAYER);

    expect(
      (await prisma.discountCode.findUnique({ where: { id: code.id } }))
        ?.usedCount,
    ).toBe(1);
    const tickets = await prisma.ticket.findMany({ where: { eventId: event.id } });
    expect(tickets.every((ticket) => ticket.pricePaidCents === 9_600)).toBe(
      true,
    );
    expect(tickets.every((ticket) => ticket.discountCodeId === code.id)).toBe(
      true,
    );
  });

  it("does not spend a code on an abandoned reservation", async () => {
    const { attendee, event, type } = await onSale();
    const code = await codeFor(event.id, { code: "ONCE", maxUses: 1 });

    await reserveTickets(attendee, event.id, type.id, 1, "ONCE");

    expect(
      (await prisma.discountCode.findUnique({ where: { id: code.id } }))
        ?.usedCount,
    ).toBe(0);
  });

  it("closes the checkout and releases the seats when the code was switched off", async () => {
    const { attendee, event, type } = await onSale(1);
    const other = await makeUser("attendee");
    const code = await codeFor(event.id, { code: "OFFNOW", maxUses: 1 });
    const { reference } = await reserveTickets(
      attendee,
      event.id,
      type.id,
      1,
      "OFFNOW",
    );

    await prisma.discountCode.update({
      where: { id: code.id },
      data: { isActive: false },
    });

    await expect(payReservation(attendee, reference, PAYER)).rejects.toThrow(
      /switched off/,
    );
    expect((await paymentFor(reference))?.status).toBe("failed");
    expect(await prisma.ticket.count()).toBe(0);

    // The failed reservation no longer holds the only seat.
    await expect(
      reserveTickets(other, event.id, type.id, 1),
    ).resolves.toHaveProperty("reference");
  });
});


// The banking details are part of the payment rule, not only of the checkout
// page: posting Pay without them must not spend the reservation.
describe("paying without banking details", () => {
  it("refuses and leaves the hold usable", async () => {
    const { attendee, event, type } = await onSale();
    const { reference } = await reserveTickets(attendee, event.id, type.id, 1);

    await expect(payReservation(attendee, reference)).rejects.toThrow(
      "Add your banking details before paying.",
    );

    const payment = await paymentFor(reference);
    expect(payment?.status).toBe("pending");
    expect(await prisma.ticket.count({ where: { eventId: event.id } })).toBe(0);
  });

  it("does not ask for an account on a free booking", async () => {
    const { attendee, event, type } = await onSale(5, 0);
    const { reference } = await reserveTickets(attendee, event.id, type.id, 1);

    const paid = await payReservation(attendee, reference);

    expect(paid.tickets).toHaveLength(1);
    const payment = await paymentFor(reference);
    expect(payment?.bankName).toBeNull();
  });
});

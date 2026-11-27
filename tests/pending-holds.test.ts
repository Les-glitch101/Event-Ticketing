import { beforeEach, describe, expect, it } from "vitest";

import { liveHoldsFor, releaseReservation, reserveTickets } from "@/lib/booking";

import { makeEvent, makeType, makeUser, prisma, resetDb } from "./helpers";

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

describe("live holds", () => {
  it("returns an open reservation with its quote, type and event", async () => {
    const { attendee, event, type } = await onSale();

    const { reference } = await reserveTickets(attendee, event.id, type.id, 3);

    const holds = await liveHoldsFor(attendee.id);

    expect(holds).toHaveLength(1);
    expect(holds[0].reference).toBe(reference);
    expect(holds[0].quantity).toBe(3);
    expect(holds[0].totalCents).toBe(36_000);
    expect(holds[0].ticketType.name).toBe(type.name);
    expect(holds[0].event.id).toBe(event.id);
    expect(holds[0].event.title).toBe(event.title);
  });

  it("leaves out a hold whose fifteen minutes have run out", async () => {
    const { attendee, event, type } = await onSale();
    const { reference } = await reserveTickets(attendee, event.id, type.id, 1);

    // Nothing sweeps an abandoned reservation, so the row still says pending.
    // The timestamp is what has to decide.
    await prisma.payment.update({
      where: { reference },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });

    const payment = await prisma.payment.findUnique({ where: { reference } });
    expect(payment?.status).toBe("pending");
    expect(await liveHoldsFor(attendee.id)).toHaveLength(0);
  });

  it("leaves out a reservation the attendee released", async () => {
    const { attendee, event, type } = await onSale();
    const { reference } = await reserveTickets(attendee, event.id, type.id, 2);

    await releaseReservation(attendee, reference);

    expect(await liveHoldsFor(attendee.id)).toHaveLength(0);
  });

  it("never shows one attendee another attendee's hold", async () => {
    const { attendee, event, type } = await onSale();
    const other = await makeUser("attendee");
    await reserveTickets(attendee, event.id, type.id, 1);

    expect(await liveHoldsFor(attendee.id)).toHaveLength(1);
    expect(await liveHoldsFor(other.id)).toHaveLength(0);
  });

  it("filters to one event when the event page asks", async () => {
    const organiser = await makeUser("organiser");
    const attendee = await makeUser("attendee");
    const first = await makeEvent(organiser, { status: "published" });
    const second = await makeEvent(organiser, { status: "published" });
    const firstType = await makeType(first.id, { quantity: 4 });
    const secondType = await makeType(second.id, { quantity: 4 });

    await reserveTickets(attendee, first.id, firstType.id, 1);
    await reserveTickets(attendee, second.id, secondType.id, 2);

    const forFirst = await liveHoldsFor(attendee.id, first.id);
    expect(forFirst).toHaveLength(1);
    expect(forFirst[0].event.id).toBe(first.id);
    expect(await liveHoldsFor(attendee.id)).toHaveLength(2);
  });
});

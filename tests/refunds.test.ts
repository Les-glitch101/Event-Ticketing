import { beforeEach, describe, expect, it } from "vitest";

import { findReceipt } from "@/lib/booking";
import { cancelMyTicket } from "@/lib/cancellation";
import { eventDashboard } from "@/lib/dashboard";
import { cancelEvent } from "@/lib/events";

import {
  bookAndPay,
  makeEvent,
  makeType,
  makeUser,
  prisma,
  resetDb,
} from "./helpers";

const HOUR = 60 * 60 * 1000;
const PRICE = 12_000;

beforeEach(async () => {
  await resetDb();
});

async function fixture(quantity = 6) {
  const organiser = await makeUser("organiser");
  const attendee = await makeUser("attendee");
  const event = await makeEvent(organiser, {
    status: "published",
    capacity: 20,
    startsAt: new Date(Date.now() + 3 * 24 * HOUR),
  });
  const type = await makeType(event.id, {
    name: "Standard",
    priceCents: PRICE,
    quantity,
  });
  return { organiser, attendee, event, type };
}

async function paymentForTicket(ticketId: string) {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: { paymentId: true },
  });
  if (!ticket?.paymentId) {
    throw new Error("The ticket has no simulated payment.");
  }
  return prisma.payment.findUniqueOrThrow({
    where: { id: ticket.paymentId },
    include: { refunds: { orderBy: { createdAt: "asc" } } },
  });
}

function refunded(payment: Awaited<ReturnType<typeof paymentForTicket>>) {
  return payment.refunds
    .filter((refund) => refund.status === "refunded")
    .reduce((total, refund) => total + refund.amountCents, 0);
}

describe("refunds on cancellation", () => {
  it("refunds a single paid ticket and shows it on the receipt", async () => {
    const { organiser, attendee, event, type } = await fixture();
    const [ticket] = await bookAndPay(attendee, event.id, type.id, 1);

    await cancelMyTicket(attendee, ticket.id);

    const payment = await paymentForTicket(ticket.id);
    expect(payment.totalCents).toBe(PRICE);
    expect(payment.refunds).toHaveLength(1);
    expect(payment.refunds[0]).toMatchObject({
      ticketId: ticket.id,
      amountCents: PRICE,
      status: "refunded",
    });
    expect(payment.refunds[0].reference).toMatch(/^REF-[0-9A-F]{10}$/);

    const receipt = await findReceipt(attendee, payment.reference);
    expect(receipt?.refunds).toHaveLength(1);
    expect(receipt?.refunds[0].ticket?.code).toBe(ticket.code);
    expect(refunded(payment)).toBe(PRICE);

    const dashboard = await eventDashboard(organiser, event.id);
    expect(dashboard.revenueCents).toBe(0);
    expect(dashboard.refundedCents).toBe(PRICE);
    // The dashboard and the payment agree on what is left after the refund.
    expect(dashboard.revenueCents).toBe(payment.totalCents - refunded(payment));
  });

  it("refunds one seat of a multi-ticket booking without touching the rest", async () => {
    const { organiser, attendee, event, type } = await fixture();
    const tickets = await bookAndPay(attendee, event.id, type.id, 3);

    await cancelMyTicket(attendee, tickets[0].id);

    let payment = await paymentForTicket(tickets[0].id);
    expect(payment.refunds).toHaveLength(1);
    expect(payment.refunds[0]).toMatchObject({
      ticketId: tickets[0].id,
      amountCents: PRICE,
      status: "refunded",
    });

    let receipt = await findReceipt(attendee, payment.reference);
    expect(receipt?.refunds).toHaveLength(1);
    expect(receipt?.tickets.filter((ticket) => ticket.status === "valid")).toHaveLength(
      2,
    );

    let dashboard = await eventDashboard(organiser, event.id);
    expect(dashboard.revenueCents).toBe(PRICE * 2);
    expect(dashboard.refundedCents).toBe(PRICE);
    expect(dashboard.revenueCents).toBe(payment.totalCents - refunded(payment));

    await cancelMyTicket(attendee, tickets[1].id);

    payment = await paymentForTicket(tickets[0].id);
    expect(payment.refunds).toHaveLength(2);
    expect(new Set(payment.refunds.map((refund) => refund.reference)).size).toBe(
      2,
    );
    expect(refunded(payment)).toBe(PRICE * 2);

    receipt = await findReceipt(attendee, payment.reference);
    expect(receipt?.refunds).toHaveLength(2);

    dashboard = await eventDashboard(organiser, event.id);
    expect(dashboard.revenueCents).toBe(PRICE);
    expect(dashboard.refundedCents).toBe(PRICE * 2);
    expect(dashboard.revenueCents).toBe(payment.totalCents - refunded(payment));
  });

  it("refunds unused tickets at an event-wide cancel and records a used ticket as no refund", async () => {
    const { organiser, attendee, event, type } = await fixture();
    const tickets = await bookAndPay(attendee, event.id, type.id, 2);

    await prisma.ticket.update({
      where: { id: tickets[0].id },
      data: {
        status: "used",
        checkedInAt: new Date(),
        checkedInById: organiser.id,
      },
    });

    await cancelEvent(organiser, event.id);

    const payment = await paymentForTicket(tickets[0].id);
    expect(payment.totalCents).toBe(PRICE * 2);
    expect(payment.refunds).toHaveLength(2);

    const usedRefund = payment.refunds.find(
      (refund) => refund.ticketId === tickets[0].id,
    );
    const unusedRefund = payment.refunds.find(
      (refund) => refund.ticketId === tickets[1].id,
    );
    expect(usedRefund).toMatchObject({
      amountCents: 0,
      status: "no_refund",
    });
    expect(unusedRefund).toMatchObject({
      amountCents: PRICE,
      status: "refunded",
    });

    const usedTicket = await prisma.ticket.findUnique({
      where: { id: tickets[0].id },
    });
    const unusedTicket = await prisma.ticket.findUnique({
      where: { id: tickets[1].id },
    });
    // The used ticket keeps its history; the unused one is cancelled.
    expect(usedTicket?.status).toBe("used");
    expect(unusedTicket?.status).toBe("cancelled");

    const receipt = await findReceipt(attendee, payment.reference);
    expect(receipt?.refunds).toHaveLength(2);
    expect(
      receipt?.refunds.find((refund) => refund.status === "no_refund")?.reason,
    ).toMatch(/already used/);

    const dashboard = await eventDashboard(organiser, event.id);
    // Only the unused seat was refunded; the dashboard still counts the
    // attended seat, and that equals the payment's net amount.
    expect(dashboard.revenueCents).toBe(PRICE);
    expect(dashboard.refundedCents).toBe(PRICE);
    expect(dashboard.revenueCents).toBe(payment.totalCents - refunded(payment));
  });

  it("does not refund or report a cancelled ticket twice when an event is cancelled afterwards", async () => {
    const { organiser, attendee, event, type } = await fixture();
    const tickets = await bookAndPay(attendee, event.id, type.id, 3);

    await cancelMyTicket(attendee, tickets[0].id);
    await cancelEvent(organiser, event.id);

    const payment = await paymentForTicket(tickets[0].id);
    expect(payment.refunds).toHaveLength(3);
    expect(
      payment.refunds.filter((refund) => refund.ticketId === tickets[0].id),
    ).toHaveLength(1);
    expect(refunded(payment)).toBe(PRICE * 3);

    const dashboard = await eventDashboard(organiser, event.id);
    expect(dashboard.revenueCents).toBe(0);
    expect(dashboard.refundedCents).toBe(PRICE * 3);
    expect(dashboard.revenueCents).toBe(payment.totalCents - refunded(payment));
  });
});

import {
  cancellationClosesAt,
  formatClosingTime,
} from "@/lib/datetime";
import { RuleError } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import { recordRefund } from "@/lib/refunds";
import type { SessionUser } from "@/lib/session";

// US-11, BR-05 and BR-06. A valid ticket can be cancelled until 48 hours before
// the event starts, and cancelling frees the seat: the booking and seat counts
// exclude cancelled tickets, so the seat is back on sale without any counter to
// decrement. Nothing is deleted, so the history still shows the ticket existed.
export async function cancelMyTicket(user: SessionUser, ticketId: string) {
  // The attendee id is in the query, so another person's ticket id is simply
  // not found rather than found and then refused.
  const ticket = await prisma.ticket.findFirst({
    where: { id: ticketId, attendeeId: user.id },
    select: {
      id: true,
      code: true,
      status: true,
      pricePaidCents: true,
      paymentId: true,
      event: { select: { startsAt: true, status: true } },
    },
  });

  if (!ticket) {
    throw new RuleError("That ticket is not yours to cancel.");
  }

  // A double submit is not an error: the first one already did the work.
  if (ticket.status === "cancelled") {
    return { code: ticket.code };
  }

  if (ticket.status === "used") {
    throw new RuleError(
      "That ticket has already been used at the door, so it cannot be cancelled.",
    );
  }

  if (ticket.event.status === "cancelled") {
    throw new RuleError(
      "The organiser cancelled this event, so the ticket is already dealt with.",
    );
  }

  const cutoff = cancellationClosesAt(ticket.event.startsAt);
  if (new Date() >= cutoff) {
    throw new RuleError(`Cancellation closed at ${formatClosingTime(cutoff)}.`);
  }

  await prisma.$transaction(async (tx) => {
    // The status guard makes two cancel clicks one cancellation, and the refund
    // and the cancelled ticket commit together.
    const cancelled = await tx.ticket.updateMany({
      where: { id: ticket.id, status: "valid" },
      data: { status: "cancelled" },
    });
    if (cancelled.count === 0) {
      const current = await tx.ticket.findUnique({
        where: { id: ticket.id },
        select: { status: true },
      });
      if (current?.status === "cancelled") {
        return;
      }
      throw new RuleError("That ticket can no longer be cancelled.");
    }

    // A seeded or comped ticket has no payment to refund. Everything sold
    // through checkout has a paymentId and a snapshot of what was paid.
    if (ticket.paymentId && ticket.pricePaidCents > 0) {
      await recordRefund(tx, {
        paymentId: ticket.paymentId,
        ticketId: ticket.id,
        amountCents: ticket.pricePaidCents,
        status: "refunded",
        reason: "Ticket cancelled by the attendee before the 48-hour cut-off.",
      });
    }
  });

  return { code: ticket.code };
}

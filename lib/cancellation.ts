import {
  cancellationClosesAt,
  formatClosingTime,
} from "@/lib/datetime";
import { RuleError } from "@/lib/events";
import { prisma } from "@/lib/prisma";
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

  await prisma.ticket.update({
    where: { id: ticket.id },
    data: { status: "cancelled" },
  });

  return { code: ticket.code };
}

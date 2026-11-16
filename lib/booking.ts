import { RuleError } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/session";
import { generateTicketCode } from "@/lib/ticket-code";

// US-09: one booking takes between one and six tickets of a single type.
export const MAX_TICKETS_PER_BOOKING = 6;

// BR-03 and BR-04. Everything happens inside one transaction: the seats are
// counted and the tickets written together, so two people tapping at once with
// one seat left cannot both get through. A refusal throws, which rolls the
// transaction back and leaves no partial booking behind.
export async function bookTickets(
  user: SessionUser,
  eventId: string,
  ticketTypeId: string,
  quantity: number,
  discountCode: string | null = null,
) {
  // The brief gives reserving to attendees: an organiser creates the event and
  // runs the door, an admin runs the accounts. Neither is buying a seat here.
  if (user.role !== "attendee") {
    throw new RuleError("Only attendees can reserve tickets.");
  }

  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new RuleError("Book at least one ticket.");
  }
  if (quantity > MAX_TICKETS_PER_BOOKING) {
    throw new RuleError(
      `A single booking is limited to ${MAX_TICKETS_PER_BOOKING} tickets.`,
    );
  }

  return prisma.$transaction(async (tx) => {
    // Sales are only open on a published event that has not started, which is
    // the same gate the public pages use.
    const event = await tx.event.findFirst({
      where: { id: eventId, status: "published", startsAt: { gt: new Date() } },
      select: { id: true, capacity: true },
    });
    if (!event) {
      throw new RuleError("This event is not on sale.");
    }

    const type = await tx.ticketType.findFirst({
      where: { id: ticketTypeId, eventId: event.id },
      select: { id: true, name: true, quantity: true, priceCents: true },
    });
    if (!type) {
      throw new RuleError("That ticket type is not on this event.");
    }

    // Cancelled tickets return their seat, so only valid and used ones count.
    const taken = { in: ["valid", "used"] };
    const [typeSold, eventSold] = await Promise.all([
      tx.ticket.count({
        where: { ticketTypeId: type.id, status: taken },
      }),
      tx.ticket.count({ where: { eventId: event.id, status: taken } }),
    ]);

    const typeLeft = type.quantity - typeSold;
    if (typeLeft <= 0) {
      throw new RuleError("This ticket type just sold out.");
    }
    if (quantity > typeLeft) {
      throw new RuleError(
        `Only ${typeLeft} ${typeLeft === 1 ? "ticket is" : "tickets are"} left on ${type.name}. Lower the quantity.`,
      );
    }

    if (quantity > event.capacity - eventSold) {
      throw new RuleError("This event just sold out.");
    }

    // A code is checked against this event only, then its use is claimed with a
    // guarded update so two bookings cannot spend the last use of a limited
    // code. One booking counts as one use, however many seats it buys.
    const code = discountCode ? discountCode.toUpperCase() : null;
    let applied: { id: string; priceCents: number } | null = null;
    if (code) {
      const record = await tx.discountCode.findFirst({
        where: { eventId: event.id, code },
        select: {
          id: true,
          kind: true,
          value: true,
          isActive: true,
          expiresAt: true,
          maxUses: true,
          usedCount: true,
        },
      });
      if (!record) {
        throw new RuleError(`"${code}" is not a valid code for this event.`);
      }
      if (!record.isActive) {
        throw new RuleError(`"${code}" is switched off.`);
      }
      if (record.expiresAt && record.expiresAt <= new Date()) {
        throw new RuleError(`"${code}" has expired.`);
      }
      if (record.maxUses !== null && record.usedCount >= record.maxUses) {
        throw new RuleError(`"${code}" has been used up.`);
      }

      const cut =
        record.kind === "percent"
          ? Math.round((type.priceCents * record.value) / 100)
          : record.value;

      const claimed = await tx.discountCode.updateMany({
        where: {
          id: record.id,
          ...(record.maxUses !== null
            ? { usedCount: { lt: record.maxUses } }
            : {}),
        },
        data: { usedCount: { increment: 1 } },
      });
      if (claimed.count === 0) {
        throw new RuleError(`"${code}" has been used up.`);
      }

      applied = {
        id: record.id,
        priceCents: Math.max(0, type.priceCents - cut),
      };
    }

    const pricePaidCents = applied?.priceCents ?? type.priceCents;
    const tickets: { id: string; code: string }[] = [];
    for (let issued = 0; issued < quantity; issued += 1) {
      tickets.push(
        await tx.ticket.create({
          data: {
            eventId: event.id,
            ticketTypeId: type.id,
            attendeeId: user.id,
            code: generateTicketCode(),
            pricePaidCents,
            discountCodeId: applied?.id ?? null,
            status: "valid",
          },
          select: { id: true, code: true },
        }),
      );
    }

    return tickets;
  });
}

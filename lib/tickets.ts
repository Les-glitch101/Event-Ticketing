import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/session";

// US-10: the attendee id is part of the query, never a filter applied after
// loading rows. An organiser looking at this page sees only the tickets they
// bought themselves, and nobody can reach someone else's tickets at all.
// Cancelled and used tickets are included: the page is a record, not just a
// list of what still works.
export function listMyTickets(user: SessionUser) {
  return prisma.ticket.findMany({
    where: { attendeeId: user.id },
    orderBy: [{ event: { startsAt: "asc" } }, { issuedAt: "asc" }],
    include: {
      event: {
        select: {
          id: true,
          title: true,
          venue: true,
          startsAt: true,
          endsAt: true,
          status: true,
        },
      },
      ticketType: { select: { name: true, priceCents: true } },
      discountCode: { select: { code: true } },
    },
  });
}

// US-12. A ticket page is for the person holding the ticket, so the lookup is
// scoped by attendee id as well as by code: someone else's code and a code that
// does not exist are both simply not found, which keeps the page from confirming
// that a guessed code is real.
export function findMyTicket(user: SessionUser, code: string) {
  return prisma.ticket.findFirst({
    where: { code, attendeeId: user.id },
    include: {
      event: {
        select: {
          id: true,
          title: true,
          venue: true,
          location: true,
          startsAt: true,
          endsAt: true,
          status: true,
        },
      },
      ticketType: { select: { name: true, priceCents: true } },
      discountCode: { select: { code: true } },
      payment: { select: { reference: true } },
    },
  });
}

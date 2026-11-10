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
          status: true,
        },
      },
      ticketType: { select: { name: true, priceCents: true } },
    },
  });
}

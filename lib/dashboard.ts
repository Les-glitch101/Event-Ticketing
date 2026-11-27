import { findOwnedEvent, RuleError } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/session";

// US-21 asks for the last twenty accepted scans.
export const RECENT_SCAN_LIMIT = 20;

export type TypeSummary = {
  id: string;
  name: string;
  priceCents: number;
  quantity: number;
  sold: number;
  checkedIn: number;
  left: number;
  revenueCents: number;
};

export type RecentScan = {
  scannedAt: Date;
  attendeeName: string;
  typeName: string;
  scannerName: string;
};

export type Dashboard = {
  event: {
    id: string;
    organiserId: string;
    title: string;
    venue: string;
    startsAt: Date;
    endsAt: Date;
    capacity: number;
    status: string;
  };
  sold: number;
  checkedIn: number;
  remaining: number;
  revenueCents: number;
  refundedCents: number;
  cancelled: number;
  types: TypeSummary[];
  recent: RecentScan[];
};

// US-20 and US-21. Sold means valid plus used, which is the same definition the
// seat counts use everywhere else; cancelled tickets are not sold, they are
// counted on their own so the number is visible without being added in.
//
// The event is fetched through the same scoped lookup the rest of the organiser
// side uses (BR-12), so another organiser's numbers are not found at all.
export async function eventDashboard(
  user: SessionUser,
  eventId: string,
): Promise<Dashboard> {
  const event = await findOwnedEvent(user, eventId);
  if (!event) {
    throw new RuleError("That event does not exist.");
  }

  // One grouped read rather than a count per type, so the page does not get
  // slower as the number of ticket types grows.
  const [rows, cancelled, refunds, recent] = await Promise.all([
    prisma.ticket.groupBy({
      by: ["ticketTypeId", "status"],
      where: { eventId: event.id, status: { in: ["valid", "used"] } },
      _count: { _all: true },
      _sum: { pricePaidCents: true },
    }),
    prisma.ticket.count({ where: { eventId: event.id, status: "cancelled" } }),
    prisma.refund.aggregate({
      where: { status: "refunded", payment: { eventId: event.id } },
      _sum: { amountCents: true },
    }),
    prisma.checkIn.findMany({
      where: { result: "accepted", ticket: { eventId: event.id } },
      orderBy: [{ scannedAt: "desc" }],
      take: RECENT_SCAN_LIMIT,
      select: {
        scannedAt: true,
        scannedBy: { select: { name: true } },
        ticket: {
          select: {
            attendee: { select: { name: true } },
            ticketType: { select: { name: true } },
          },
        },
      },
    }),
  ]);

  const soldByType = new Map<string, number>();
  const usedByType = new Map<string, number>();
  const revenueByType = new Map<string, number>();
  for (const row of rows) {
    const count = row._count._all;
    revenueByType.set(
      row.ticketTypeId,
      (revenueByType.get(row.ticketTypeId) ?? 0) + (row._sum.pricePaidCents ?? 0),
    );
    soldByType.set(
      row.ticketTypeId,
      (soldByType.get(row.ticketTypeId) ?? 0) + count,
    );
    if (row.status === "used") {
      usedByType.set(
        row.ticketTypeId,
        (usedByType.get(row.ticketTypeId) ?? 0) + count,
      );
    }
  }

  const types: TypeSummary[] = event.ticketTypes.map((type) => {
    const typeSold = soldByType.get(type.id) ?? 0;
    const typeUsed = usedByType.get(type.id) ?? 0;
    return {
      id: type.id,
      name: type.name,
      priceCents: type.priceCents,
      quantity: type.quantity,
      sold: typeSold,
      checkedIn: typeUsed,
      left: Math.max(0, type.quantity - typeSold),
      // What the seats actually sold for, including discounted tickets, rather
      // than the list price times a count.
      revenueCents: revenueByType.get(type.id) ?? 0,
    };
  });

  const sold = types.reduce((total, type) => total + type.sold, 0);

  return {
    event: {
      id: event.id,
      organiserId: event.organiserId,
      title: event.title,
      venue: event.venue,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      capacity: event.capacity,
      status: event.status,
    },
    sold,
    checkedIn: types.reduce((total, type) => total + type.checkedIn, 0),
    remaining: Math.max(0, event.capacity - sold),
    revenueCents: types.reduce((total, type) => total + type.revenueCents, 0),
    // Shown beside revenue so the organiser can reconcile a payment's net
    // amount with the tickets that remain valid or used.
    refundedCents: refunds._sum.amountCents ?? 0,
    cancelled,
    types,
    recent: recent.map((row) => ({
      scannedAt: row.scannedAt,
      attendeeName: row.ticket.attendee.name,
      typeName: row.ticket.ticketType.name,
      scannerName: row.scannedBy.name,
    })),
  };
}

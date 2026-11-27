import { PrismaClient } from "@prisma/client";

import { payReservation, reserveTickets } from "@/lib/booking";
import type { Payer } from "@/lib/bank-rules";
import { resetRateLimits } from "@/lib/rate-limit";
import type { SessionUser } from "@/lib/session";

// The same client the app uses, pointed at prisma/test.db by vitest.config.ts.
export const prisma = new PrismaClient();

// Every fixture booking pays from the same simulated account. The rules keep
// the snapshot on the payment; only the last four digits exist.
export const TEST_PAYER: Payer = { bankName: "FNB", accountLast4: "6789" };

let counter = 0;

// Unique emails and ticket codes, so one test cannot collide with another.
function nextId() {
  counter += 1;
  return counter;
}

// Cleared in dependency order. Foreign keys restrict deletion, which is the
// point of the design, so the order matters here too.
export async function resetDb() {
  resetRateLimits();
  await prisma.checkIn.deleteMany();
  await prisma.refund.deleteMany();
  await prisma.ticket.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.ticketType.deleteMany();
  await prisma.event.deleteMany();
  await prisma.user.deleteMany();
}

// Reserving and paying are two steps now, so every fixture that needs real
// tickets goes through both. The reservations in a refusal test throw before a
// payment row is written, which is what those tests assert.
export async function bookAndPay(
  attendee: SessionUser,
  eventId: string,
  ticketTypeId: string,
  quantity: number,
  discountCode: string | null = null,
) {
  const { reference } = await reserveTickets(
    attendee,
    eventId,
    ticketTypeId,
    quantity,
    discountCode,
  );
  const paid = await payReservation(attendee, reference, TEST_PAYER);
  return paid.tickets;
}

export async function makeUser(role: string): Promise<SessionUser> {
  const n = nextId();
  return prisma.user.create({
    data: {
      name: `${role} ${n}`,
      email: `${role}${n}@test.local`,
      // Never checked in these tests; hashing on every fixture would only slow
      // the suite down.
      passwordHash: "not-a-real-hash",
      // Fixtures stand in for accounts that already confirmed their address.
      emailVerifiedAt: new Date(),
      role,
    },
    select: { id: true, name: true, email: true, role: true },
  });
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

type EventOverrides = {
  title: string;
  venue: string;
  location: string;
  capacity: number;
  status: string;
  startsAt: Date;
  endsAt: Date;
};

export async function makeEvent(
  organiser: SessionUser,
  overrides: Partial<EventOverrides> = {},
) {
  const startsAt = overrides.startsAt ?? new Date(Date.now() + 7 * DAY);

  return prisma.event.create({
    data: {
      organiserId: organiser.id,
      title: overrides.title ?? `Test event ${nextId()}`,
      venue: overrides.venue ?? "Test venue",
      location: overrides.location ?? "1 Test Street, Braamfontein",
      description: null,
      startsAt,
      endsAt: overrides.endsAt ?? new Date(startsAt.getTime() + 2 * HOUR),
      capacity: overrides.capacity ?? 10,
      status: overrides.status ?? "draft",
    },
  });
}

export function makeType(
  eventId: string,
  input: {
    name?: string;
    priceCents?: number;
    quantity: number;
    requiresStudentVerification?: boolean;
  },
) {
  return prisma.ticketType.create({
    data: {
      eventId,
      name: input.name ?? `Type ${nextId()}`,
      priceCents: input.priceCents ?? 10_000,
      quantity: input.quantity,
      requiresStudentVerification:
        input.requiresStudentVerification ?? false,
    },
  });
}

export async function makeTicket(input: {
  eventId: string;
  ticketTypeId: string;
  attendeeId: string;
  status?: string;
  pricePaidCents?: number;
}) {
  // Fixtures default to what the type charges, which is what booking would
  // have recorded unless a discount code was applied.
  const type = await prisma.ticketType.findUnique({
    where: { id: input.ticketTypeId },
    select: { priceCents: true },
  });

  return prisma.ticket.create({
    data: {
      eventId: input.eventId,
      ticketTypeId: input.ticketTypeId,
      attendeeId: input.attendeeId,
      code: `TIXTEST${String(nextId()).padStart(6, "0")}`,
      pricePaidCents: input.pricePaidCents ?? type?.priceCents ?? 0,
      status: input.status ?? "valid",
    },
  });
}

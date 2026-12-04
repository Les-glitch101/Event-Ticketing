import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";

import type { Payer } from "@/lib/bank-rules";
import { RuleError } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import { takeRateLimit } from "@/lib/rate-limit";
import type { SessionUser } from "@/lib/session";
import { studentVerificationRefusal } from "@/lib/student-verification";
import { generateTicketCode } from "@/lib/ticket-code";

// US-09: one booking takes between one and six tickets of a single type.
export const MAX_TICKETS_PER_BOOKING = 6;

// A reservation holds its seats while the attendee is on the simulated payment
// page. The hold is a timestamp rather than a scheduled job: every availability
// query ignores a pending payment whose expiresAt has passed, so an abandoned
// checkout releases its seats by itself.
export const PAYMENT_HOLD_MINUTES = 15;

// One account can leave two checkouts open at a time. Without this, a script
// could create reservation after reservation and keep an event's seats out of
// circulation until each fifteen-minute hold ran out.
export const MAX_ACTIVE_HOLDS = 2;

// Attempts are limited as well as successful holds, so repeatedly posting an
// invalid reservation cannot be used to probe the event or ticket-type rules.
export const RESERVATION_RATE_LIMIT = 6;
export const RESERVATION_RATE_WINDOW_MINUTES = 10;
export const PAYMENT_RATE_LIMIT = 10;
export const PAYMENT_RATE_WINDOW_MINUTES = 10;

// SQLite does not handle several interactive transactions writing the same
// payment at once well. Serialising by reference means the first Pay commits
// and the others read the paid row instead of all waiting on the write lock.
const paymentLocks = new Map<string, Promise<void>>();

async function withPaymentLock<T>(
  reference: string,
  work: () => Promise<T>,
): Promise<T> {
  const previous = paymentLocks.get(reference) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => gate);
  paymentLocks.set(reference, queued);

  await previous;
  try {
    return await work();
  } finally {
    release();
    if (paymentLocks.get(reference) === queued) {
      paymentLocks.delete(reference);
    }
  }
}

function enforceRateLimit(
  key: string,
  limit: number,
  windowMinutes: number,
  action: "reservation" | "payment",
) {
  const result = takeRateLimit(key, limit, windowMinutes * 60 * 1000);
  if (result.allowed) {
    return;
  }

  const minutes = Math.max(1, Math.ceil(result.retryAfterSeconds / 60));
  throw new RuleError(
    `Too many ${action} attempts. Try again in about ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
  );
}

const TAKEN_STATUSES = { in: ["valid", "used"] };

// A refusal that should also close the reservation, so an unpayable checkout
// does not keep blocking seats until its hold runs out.
class PaymentRuleError extends RuleError {
  constructor(
    message: string,
    readonly paymentStatus: "expired" | "failed" = "failed",
  ) {
    super(message);
    this.name = "PaymentRuleError";
  }
}

// The conditional claim below lost the race: another request has already paid
// this reservation. It is not a failure, so the caller returns that payment's
// tickets instead of closing the row or issuing another set.
class PaymentAlreadyPaidError extends RuleError {
  constructor() {
    super("This payment has already been processed.");
    this.name = "PaymentAlreadyPaidError";
  }
}

// Prisma's code for a write conflict or deadlock, which is what a second
// simultaneous transaction can receive from SQLite instead of a zero count.
function isWriteConflict(error: unknown) {
  return (error as { code?: string }).code === "P2034";
}

async function paidResult(user: SessionUser, reference: string) {
  const payment = await prisma.payment.findFirst({
    where: { reference, attendeeId: user.id, status: "paid" },
    include: {
      tickets: {
        orderBy: { issuedAt: "asc" },
        select: { id: true, code: true },
      },
    },
  });
  if (!payment) {
    return null;
  }
  return { reference, tickets: payment.tickets, alreadyPaid: true };
}

type DiscountRow = {
  id: string;
  kind: string;
  value: number;
  isActive: boolean;
  expiresAt: Date | null;
  maxUses: number | null;
  usedCount: number;
};

function assertDiscountUsable(record: DiscountRow, code: string) {
  if (!record.isActive) {
    throw new RuleError(`"${code}" is switched off.`);
  }
  if (record.expiresAt && record.expiresAt <= new Date()) {
    throw new RuleError(`"${code}" has expired.`);
  }
  if (record.maxUses !== null && record.usedCount >= record.maxUses) {
    throw new RuleError(`"${code}" has been used up.`);
  }
}

// The reduction is per ticket and rounded to the cent, then floored at zero.
function discountedPrice(typePriceCents: number, record: DiscountRow) {
  const cut =
    record.kind === "percent"
      ? Math.round((typePriceCents * record.value) / 100)
      : record.value;
  return Math.max(0, typePriceCents - cut);
}

async function availability(
  tx: Prisma.TransactionClient,
  eventId: string,
  ticketTypeId: string,
  now: Date,
  excludePaymentId?: string,
) {
  const held = {
    eventId,
    status: "pending",
    expiresAt: { gt: now },
    ...(excludePaymentId ? { id: { not: excludePaymentId } } : {}),
  };

  const [typeSold, eventSold, typeHold, eventHold] = await Promise.all([
    tx.ticket.count({
      where: { ticketTypeId, status: TAKEN_STATUSES },
    }),
    tx.ticket.count({ where: { eventId, status: TAKEN_STATUSES } }),
    tx.payment.aggregate({
      where: { ...held, ticketTypeId },
      _sum: { quantity: true },
    }),
    tx.payment.aggregate({ where: held, _sum: { quantity: true } }),
  ]);

  return {
    typeSold,
    eventSold,
    typeHeld: typeHold._sum.quantity ?? 0,
    eventHeld: eventHold._sum.quantity ?? 0,
  };
}

// The public event page uses this so a seat being paid for disappears from the
// seats-left count immediately, and comes back if the checkout is abandoned.
export async function activeHoldsByType(eventId: string) {
  const rows = await prisma.payment.groupBy({
    by: ["ticketTypeId"],
    where: { eventId, status: "pending", expiresAt: { gt: new Date() } },
    _sum: { quantity: true },
  });
  return new Map(
    rows.map((row) => [row.ticketTypeId, row._sum.quantity ?? 0]),
  );
}

export function generatePaymentReference() {
  return `PAY-${randomBytes(5).toString("hex").toUpperCase()}`;
}

export type LiveHold = {
  reference: string;
  quantity: number;
  totalCents: number;
  expiresAt: Date;
  event: { id: string; title: string; venue: string; startsAt: Date };
  ticketType: { name: string };
};

// The reservations an attendee can still act on. A hold is a payment with no
// ticket behind it, so leaving the checkout hides it everywhere else: this is
// what lets the event page and My tickets offer the way back in, and the way
// to free the seats without waiting for the timer.
//
// The timestamp decides, not the status. Nothing sweeps an abandoned
// reservation, so a row can still read "pending" long after its fifteen
// minutes and must not be offered as resumable.
export async function liveHoldsFor(
  attendeeId: string,
  eventId?: string,
): Promise<LiveHold[]> {
  return prisma.payment.findMany({
    where: {
      attendeeId,
      status: "pending",
      expiresAt: { gt: new Date() },
      ...(eventId ? { eventId } : {}),
    },
    orderBy: { expiresAt: "asc" },
    select: {
      reference: true,
      quantity: true,
      totalCents: true,
      expiresAt: true,
      event: { select: { id: true, title: true, venue: true, startsAt: true } },
      ticketType: { select: { name: true } },
    },
  });
}

// Reserving writes no ticket. It records the quote and the reference, and holds
// the seats until PAYMENT_HOLD_MINUTES have passed.
export async function reserveTickets(
  user: SessionUser,
  eventId: string,
  ticketTypeId: string,
  quantity: number,
  discountCode: string | null = null,
) {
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

  enforceRateLimit(
    `reservation:${user.id}`,
    RESERVATION_RATE_LIMIT,
    RESERVATION_RATE_WINDOW_MINUTES,
    "reservation",
  );

  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const activeHolds = await tx.payment.count({
      where: {
        attendeeId: user.id,
        status: "pending",
        expiresAt: { gt: now },
      },
    });
    if (activeHolds >= MAX_ACTIVE_HOLDS) {
      throw new RuleError(
        `You already have ${MAX_ACTIVE_HOLDS} unpaid reservations. Pay for one or release its seats before starting another.`,
      );
    }

    const event = await tx.event.findFirst({
      where: { id: eventId, status: "published", startsAt: { gt: now } },
      select: { id: true, capacity: true },
    });
    if (!event) {
      throw new RuleError("This event is not on sale.");
    }

    const type = await tx.ticketType.findFirst({
      where: { id: ticketTypeId, eventId: event.id },
      select: {
        id: true,
        name: true,
        quantity: true,
        priceCents: true,
        requiresStudentVerification: true,
      },
    });
    if (!type) {
      throw new RuleError("That ticket type is not on this event.");
    }

    if (type.requiresStudentVerification) {
      const account = await tx.user.findUnique({
        where: { id: user.id },
        select: { studentVerificationStatus: true },
      });
      const refusal = studentVerificationRefusal(
        account?.studentVerificationStatus,
      );
      if (refusal) {
        throw new RuleError(refusal);
      }
    }

    const { typeSold, eventSold, typeHeld, eventHeld } = await availability(
      tx,
      event.id,
      type.id,
      now,
    );

    const typeLeft = type.quantity - typeSold - typeHeld;
    if (typeLeft <= 0) {
      throw new RuleError("This ticket type just sold out.");
    }
    if (quantity > typeLeft) {
      throw new RuleError(
        `Only ${typeLeft} ${typeLeft === 1 ? "ticket is" : "tickets are"} left on ${type.name}. Lower the quantity.`,
      );
    }

    if (quantity > event.capacity - eventSold - eventHeld) {
      throw new RuleError("This event just sold out.");
    }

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
      assertDiscountUsable(record, code);

      // Nothing is claimed yet. The use is taken when the payment completes,
      // so an abandoned checkout does not spend a limited code.
      applied = {
        id: record.id,
        priceCents: discountedPrice(type.priceCents, record),
      };
    }

    const unitPriceCents = applied?.priceCents ?? type.priceCents;
    const payment = await tx.payment.create({
      data: {
        reference: generatePaymentReference(),
        attendeeId: user.id,
        eventId: event.id,
        ticketTypeId: type.id,
        discountCodeId: applied?.id ?? null,
        quantity,
        unitPriceCents,
        totalCents: unitPriceCents * quantity,
        status: "pending",
        expiresAt: new Date(now.getTime() + PAYMENT_HOLD_MINUTES * 60 * 1000),
      },
      select: { reference: true, expiresAt: true },
    });

    return payment;
  });
}

// Completing the simulated payment is one transaction: the seats are checked
// again with this reservation's own hold excluded, a limited code is claimed,
// the payment is claimed with a conditional update, and only then are the
// tickets written. If any rule fails the whole thing rolls back and the
// reservation is closed by the exported wrapper outside the transaction.
async function payOnce(
  user: SessionUser,
  reference: string,
  payer: Payer | null,
) {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({
      where: { reference, attendeeId: user.id },
      include: {
        event: {
          select: {
            id: true,
            capacity: true,
            status: true,
            startsAt: true,
          },
        },
        ticketType: {
          select: {
            id: true,
            name: true,
            quantity: true,
            requiresStudentVerification: true,
          },
        },
      },
    });
    if (!payment) {
      throw new RuleError("That payment was not found.");
    }

    if (payment.status === "paid") {
      const tickets = await tx.ticket.findMany({
        where: { paymentId: payment.id },
        orderBy: { issuedAt: "asc" },
        select: { id: true, code: true },
      });
      return { reference, tickets, alreadyPaid: true };
    }

    if (payment.status !== "pending") {
      throw new RuleError(
        payment.status === "expired"
          ? "The hold on these seats expired. Start the booking again."
          : "This payment is closed. Start the booking again.",
      );
    }

    const now = new Date();
    if (payment.expiresAt <= now) {
      throw new PaymentRuleError(
        "The 15-minute hold on these seats expired. Start the booking again.",
        "expired",
      );
    }

    if (payment.event.status !== "published" || payment.event.startsAt <= now) {
      throw new RuleError(
        "This event is no longer on sale. Your simulated card was not charged.",
      );
    }

    if (payment.ticketType.requiresStudentVerification) {
      const account = await tx.user.findUnique({
        where: { id: user.id },
        select: { studentVerificationStatus: true },
      });
      const refusal = studentVerificationRefusal(
        account?.studentVerificationStatus,
      );
      if (refusal) {
        throw new RuleError(`${refusal} Your simulated card was not charged.`);
      }
    }

    const { typeSold, eventSold, typeHeld, eventHeld } = await availability(
      tx,
      payment.eventId,
      payment.ticketTypeId,
      now,
      payment.id,
    );

    const typeLeft =
      payment.ticketType.quantity - typeSold - typeHeld;
    if (payment.quantity > typeLeft) {
      throw new RuleError(
        typeLeft <= 0
          ? "This ticket type sold out before the payment completed. Your simulated card was not charged."
          : `Only ${typeLeft} ${typeLeft === 1 ? "seat is" : "seats are"} left now, and this booking has ${payment.quantity}. Your simulated card was not charged.`,
      );
    }

    if (payment.quantity > payment.event.capacity - eventSold - eventHeld) {
      throw new RuleError(
        "The event sold out before the payment completed. Your simulated card was not charged.",
      );
    }

    if (payment.discountCodeId) {
      const record = await tx.discountCode.findUnique({
        where: { id: payment.discountCodeId },
        select: {
          id: true,
          code: true,
          kind: true,
          value: true,
          isActive: true,
          expiresAt: true,
          maxUses: true,
          usedCount: true,
        },
      });
      if (!record) {
        throw new RuleError(
          "The discount code on this booking is no longer available. Start the booking again.",
        );
      }
      assertDiscountUsable(record, record.code);

      // One paid booking is one use, whatever its seat count: a group booking
      // takes a single use, which is the limit the organiser screen sets. The
      // guarded update is what stops two checkouts spending the last use of a
      // limited code at the same moment.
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
        throw new RuleError(
          `"${record.code}" has been used up. Start the booking again.`,
        );
      }
    }

    // The atomic claim. Two Pay posts can both read "pending" above; only
    // the conditional update that matches a row may go on to create tickets.
    // The second one either sees a zero count or a write conflict and is
    // returned the already-paid tickets by the wrapper below.
    const paidAt = new Date();
    const claimed = await tx.payment.updateMany({
      where: {
        id: payment.id,
        status: "pending",
        expiresAt: { gt: now },
      },
      data: {
        status: "paid",
        paidAt,
        bankName: payer?.bankName ?? null,
        bankLast4: payer?.accountLast4 ?? null,
      },
    });
    if (claimed.count === 0) {
      const current = await tx.payment.findUnique({
        where: { id: payment.id },
        select: { status: true },
      });
      if (current?.status === "paid") {
        throw new PaymentAlreadyPaidError();
      }
      throw new RuleError("This payment is closed. Start the booking again.");
    }

    const tickets: { id: string; code: string }[] = [];
    for (let issued = 0; issued < payment.quantity; issued += 1) {
      tickets.push(
        await tx.ticket.create({
          data: {
            eventId: payment.eventId,
            ticketTypeId: payment.ticketTypeId,
            attendeeId: user.id,
            code: generateTicketCode(),
            pricePaidCents: payment.unitPriceCents,
            discountCodeId: payment.discountCodeId,
            paymentId: payment.id,
            status: "valid",
          },
          select: { id: true, code: true },
        }),
      );
    }

    return { reference, tickets, alreadyPaid: false };
  });
}

export async function payReservation(
  user: SessionUser,
  reference: string,
  payer: Payer | null = null,
) {
  if (user.role !== "attendee") {
    throw new RuleError("Only attendees can pay for tickets.");
  }

  // A paid booking records the account the debit came from. Checked before
  // the payment transaction so a missing form leaves the hold usable instead
  // of marking the reservation failed. A free booking needs no account.
  if (payer === null) {
    const reservation = await prisma.payment.findFirst({
      where: { reference, attendeeId: user.id },
      select: { totalCents: true, status: true },
    });
    if (!reservation) {
      throw new RuleError("That reservation was not found.");
    }
    if (reservation.status === "pending" && reservation.totalCents > 0) {
      throw new RuleError("Add your banking details before paying.");
    }
  }

  enforceRateLimit(
    `payment:${user.id}`,
    PAYMENT_RATE_LIMIT,
    PAYMENT_RATE_WINDOW_MINUTES,
    "payment",
  );

  return withPaymentLock(reference, () =>
    settlePayment(user, reference, payer),
  );
}

async function settlePayment(
  user: SessionUser,
  reference: string,
  payer: Payer | null,
) {
  // A second simultaneous post must never write a second set of tickets. The
  // conditional claim inside payOnce decides the single winner; the loser
  // reads the same paid row and returns its tickets. A SQLite write conflict
  // is retried once, then answered from the paid row if the winner committed.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await payOnce(user, reference, payer);
    } catch (error) {
      if (error instanceof PaymentAlreadyPaidError) {
        const existing = await paidResult(user, reference);
        if (existing) {
          return existing;
        }
        throw new RuleError(
          "This payment is already being processed. Open the receipt in a moment.",
        );
      }

      if (isWriteConflict(error)) {
        const existing = await paidResult(user, reference);
        if (existing) {
          return existing;
        }
        if (attempt === 0) {
          continue;
        }
        throw new RuleError(
          "Another payment attempt is still finishing. Refresh in a moment to see the receipt.",
        );
      }

      if (error instanceof RuleError) {
        await prisma.payment.updateMany({
          where: { reference, attendeeId: user.id, status: "pending" },
          data: {
            status:
              error instanceof PaymentRuleError
                ? error.paymentStatus
                : "failed",
          },
        });
      }
      throw error;
    }
  }

  throw new RuleError("The payment could not be completed. Try again.");
}

// An attendee can give a hold back without waiting for its timer. The update is
// conditional on the row still being pending, so clicking twice or racing a Pay
// post cannot turn a paid reservation into a released one.
export async function releaseReservation(
  user: SessionUser,
  reference: string,
): Promise<{ reference: string; eventId: string; released: boolean }> {
  if (user.role !== "attendee") {
    throw new RuleError("Only attendees can release a reservation.");
  }

  const payment = await prisma.payment.findFirst({
    where: { reference, attendeeId: user.id },
    select: { id: true, eventId: true, status: true },
  });
  if (!payment) {
    throw new RuleError("That reservation was not found.");
  }
  if (payment.status === "paid") {
    throw new RuleError(
      "This booking is already paid. Cancel the tickets from My tickets instead.",
    );
  }
  if (payment.status !== "pending") {
    return { reference, eventId: payment.eventId, released: false };
  }

  const changed = await prisma.payment.updateMany({
    where: { id: payment.id, status: "pending" },
    data: { status: "released" },
  });
  if (changed.count === 0) {
    // A Pay post may have won the race after the read above. Never tell the
    // attendee their seats were released when the booking is actually paid.
    const current = await prisma.payment.findUnique({
      where: { id: payment.id },
      select: { status: true },
    });
    if (current?.status === "paid") {
      throw new RuleError(
        "This booking is already paid. Cancel the tickets from My tickets instead.",
      );
    }
  }

  return {
    reference,
    eventId: payment.eventId,
    released: changed.count > 0,
  };
}

export async function findCheckout(user: SessionUser, reference: string) {
  const payment = await prisma.payment.findFirst({
    where: { reference, attendeeId: user.id },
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
      ticketType: { select: { name: true } },
      discountCode: { select: { code: true } },
    },
  });
  if (!payment) {
    return null;
  }

  if (payment.status === "pending" && payment.expiresAt <= new Date()) {
    await prisma.payment.updateMany({
      where: { id: payment.id, status: "pending" },
      data: { status: "expired" },
    });
    return { ...payment, status: "expired" };
  }

  return payment;
}

// The receipt lookup is scoped by attendee id, so a reference typed by someone
// else is not found rather than found and then refused.
export function findReceipt(user: SessionUser, reference: string) {
  return prisma.payment.findFirst({
    where: { reference, attendeeId: user.id },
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
      ticketType: { select: { name: true } },
      discountCode: { select: { code: true } },
      tickets: {
        orderBy: { issuedAt: "asc" },
        select: { id: true, code: true, status: true },
      },
      refunds: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          reference: true,
          amountCents: true,
          status: true,
          reason: true,
          createdAt: true,
          ticket: { select: { code: true } },
        },
      },
    },
  });
}

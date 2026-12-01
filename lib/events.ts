import { formatDate, sastDayWindow } from "@/lib/datetime";
import { prisma } from "@/lib/prisma";
import { recordRefund } from "@/lib/refunds";
import type { SessionUser } from "@/lib/session";

// Rules that a page or an action must not be trusted to remember. Anything
// thrown from here is a message written for the organiser to read.
export class RuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuleError";
  }
}

export function isManager(user: Pick<SessionUser, "role">) {
  return user.role === "organiser" || user.role === "admin";
}

// An admin's side of the system is oversight: accounts, student approvals and
// the numbers on every event. Everything that changes an event is the
// organiser's work, so each writer below refuses an admin rather than trusting
// the page not to show the button.
function requireOrganiser(user: SessionUser, action = "change an event") {
  if (user.role === "organiser") {
    return;
  }
  throw new RuleError(
    user.role === "admin"
      ? "Admin accounts oversee events; only an organiser can change one."
      : `Only organisers can ${action}.`,
  );
}

// BR-12: every organiser query is scoped by owner inside the where clause, not
// filtered in a page after loading rows that should never have been read.
// An admin sees every event, which is what US-23 needs.
function ownerScope(user: SessionUser): { organiserId?: string } {
  return user.role === "admin" ? {} : { organiserId: user.id };
}

export type EventInput = {
  title: string;
  venue: string;
  description: string | null;
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  location: string;
};

export function listMyEvents(user: SessionUser) {
  return prisma.event.findMany({
    where: { ...ownerScope(user) },
    orderBy: [{ startsAt: "desc" }],
    include: { ticketTypes: { orderBy: [{ priceCents: "asc" }] } },
  });
}

// US-07: the public view of one event, behind the same gate as the list. A
// draft, a cancelled event or one that has already started is not found, so a
// copied link cannot reveal something the list would not show.
export function findPublicEvent(eventId: string) {
  return prisma.event.findFirst({
    where: { id: eventId, status: "published", startsAt: { gt: new Date() } },
    include: {
      ticketTypes: { orderBy: [{ priceCents: "asc" }, { name: "asc" }] },
    },
  });
}

// The client is a parameter so a rule that decides the write can read the same
// rows inside that write's transaction. Pages pass nothing and read normally.
type EventReader = Pick<typeof prisma, "event">;

export function findOwnedEvent(
  user: SessionUser,
  eventId: string,
  db: EventReader = prisma,
) {
  return db.event.findFirst({
    where: { id: eventId, ...ownerScope(user) },
    include: {
      ticketTypes: { orderBy: [{ priceCents: "asc" }, { name: "asc" }] },
    },
  });
}

// The same guard in every writer, so a missing event and a cancelled one cannot
// get different treatment depending on which form was posted. Callers pass the
// transaction so the check is part of the write it protects.
async function findEditableEvent(
  user: SessionUser,
  eventId: string,
  db: EventReader,
  cancelledMessage: string,
) {
  const event = await findOwnedEvent(user, eventId, db);
  if (!event) {
    throw new RuleError("That event does not exist.");
  }
  if (event.status === "cancelled") {
    throw new RuleError(cancelledMessage);
  }
  return event;
}

export async function createEvent(user: SessionUser, input: EventInput) {
  requireOrganiser(user, "create events");

  // US-04: everything starts as a draft, so a half-written event never reaches
  // the public list.
  return prisma.event.create({
    data: { ...input, organiserId: user.id, status: "draft" },
    select: { id: true },
  });
}

export async function updateEvent(
  user: SessionUser,
  eventId: string,
  input: EventInput,
) {
  requireOrganiser(user);

  // The allocation is summed in the transaction that writes the capacity, so a
  // quantity raised by a second tab cannot land between the read and the write.
  return prisma.$transaction(async (tx) => {
    const event = await findEditableEvent(
      user,
      eventId,
      tx,
      "A cancelled event cannot be edited.",
    );

    const allocated = await allocatedSeats(event.id, { db: tx });
    if (input.capacity < allocated) {
      throw new RuleError(
        `${allocated} seats are already allocated to ticket types, so the capacity cannot go below that.`,
      );
    }

    await tx.event.update({ where: { id: event.id }, data: input });
    return event.id;
  });
}

// One sum, used by every rule that needs the seats allocated to types. The
// client defaults to the normal one for reads outside a transaction.
export async function allocatedSeats(
  eventId: string,
  options: {
    exceptTypeId?: string;
    db?: Pick<typeof prisma, "ticketType">;
  } = {},
) {
  const { exceptTypeId, db = prisma } = options;
  const rows = await db.ticketType.findMany({
    where: {
      eventId,
      ...(exceptTypeId ? { id: { not: exceptTypeId } } : {}),
    },
    select: { quantity: true },
  });
  return rows.reduce((total, row) => total + row.quantity, 0);
}

type TicketTypeInput = {
  name: string;
  priceCents: number;
  quantity: number;
  requiresStudentVerification?: boolean;
};

// BR-02. The sum is read inside the same transaction as the write, so two tabs
// adding a type at once cannot both pass the check.
export async function addTicketType(
  user: SessionUser,
  eventId: string,
  input: TicketTypeInput,
) {
  requireOrganiser(user);

  try {
    return await prisma.$transaction(async (tx) => {
      const event = await findEditableEvent(
        user,
        eventId,
        tx,
        "A cancelled event cannot take new ticket types.",
      );

      const allocated = await allocatedSeats(event.id, { db: tx });
      const left = event.capacity - allocated;

      if (input.quantity > left) {
        throw new RuleError(
          left <= 0
            ? `All ${event.capacity} seats are already allocated to ticket types. Raise the capacity, or lower an existing quantity first.`
            : `Only ${left} of ${event.capacity} seats are unallocated. Lower the quantity, or raise the capacity first.`,
        );
      }

      await tx.ticketType.create({
        data: {
          eventId: event.id,
          ...input,
          requiresStudentVerification:
            input.requiresStudentVerification ?? false,
        },
      });

      return event.id;
    });
  } catch (error) {
    // The unique index on (eventId, name) is the real guard against two
    // "Standard" rows, so report it rather than returning a 500.
    if ((error as { code?: string }).code === "P2002") {
      throw new RuleError(
        `This event already has a ticket type called "${input.name}".`,
      );
    }
    throw error;
  }
}

export async function updateTicketType(
  user: SessionUser,
  eventId: string,
  typeId: string,
  input: TicketTypeInput,
) {
  requireOrganiser(user);

  try {
    return await prisma.$transaction(async (tx) => {
      const event = await findEditableEvent(
        user,
        eventId,
        tx,
        "A cancelled event cannot be edited.",
      );

      const type = event.ticketTypes.find((row) => row.id === typeId);
      if (!type) {
        throw new RuleError("That ticket type is no longer on this event.");
      }

      const issued = await tx.ticket.count({
        where: {
          ticketTypeId: type.id,
          status: { in: ["valid", "used"] },
        },
      });
      if (input.quantity < issued) {
        throw new RuleError(
          `${issued} ${issued === 1 ? "ticket has" : "tickets have"} already been issued on this type, so the seats cannot drop below that.`,
        );
      }

      const allocated = await allocatedSeats(event.id, {
        exceptTypeId: type.id,
        db: tx,
      });
      if (allocated + input.quantity > event.capacity) {
        throw new RuleError(
          `That would allocate ${allocated + input.quantity} seats on an event with ${event.capacity}. Change the other types or raise the capacity.`,
        );
      }

      await tx.ticketType.update({
        where: { id: type.id },
        data: {
          name: input.name,
          priceCents: input.priceCents,
          quantity: input.quantity,
          ...(input.requiresStudentVerification === undefined
            ? {}
            : {
                requiresStudentVerification:
                  input.requiresStudentVerification,
              }),
        },
      });

      return event.id;
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      throw new RuleError(
        `This event already has a ticket type called "${input.name}".`,
      );
    }
    throw error;
  }
}

export async function removeTicketType(
  user: SessionUser,
  eventId: string,
  typeId: string,
) {
  requireOrganiser(user);

  // Counted in the deleting transaction: a ticket issued at the same moment
  // must make the delete refuse rather than leave a dangling foreign key.
  return prisma.$transaction(async (tx) => {
    const event = await findOwnedEvent(user, eventId, tx);
    if (!event) {
      throw new RuleError("That event does not exist.");
    }

    const type = event.ticketTypes.find((row) => row.id === typeId);
    if (!type) {
      throw new RuleError("That ticket type is no longer on this event.");
    }

    // Cancelled tickets count too. The foreign key restricts deletion and the
    // history has to keep pointing at something, so the answer is no.
    const issued = await tx.ticket.count({ where: { ticketTypeId: type.id } });
    if (issued > 0) {
      throw new RuleError(
        `"${type.name}" has ${issued} ${issued === 1 ? "ticket" : "tickets"} against it, so it cannot be removed. Reduce its quantity instead.`,
      );
    }

    await tx.ticketType.delete({ where: { id: type.id } });
    return event.id;
  });
}

export function publishBlockers(event: {
  startsAt: Date;
  status: string;
  ticketTypes: { quantity: number }[];
}) {
  const blockers: string[] = [];

  if (event.ticketTypes.length === 0) {
    // every() on an empty list is true, so this has to be an else: otherwise a
    // draft with no types reports both lines and the second one is nonsense.
    blockers.push("Add at least one ticket type, or there is nothing to sell.");
  } else if (event.ticketTypes.every((type) => type.quantity === 0)) {
    blockers.push("Every ticket type has zero seats.");
  }
  if (event.startsAt <= new Date()) {
    blockers.push(
      "The start time has already passed. Move the event forward before publishing it.",
    );
  }

  return blockers;
}

type VenueNeighbour = {
  id: string;
  title: string;
  venue: string;
  startsAt: Date;
};

// Two organisers rarely type a venue the same way, and the SQLite connector has
// no case-insensitive comparison, so the match runs on one normalised form:
// lowercase, punctuation read as a space. It cannot know that "Ellis Park,
// Johannesburg" and "Coca-Cola Park" are the same place, which is why this
// reports a likely clash rather than refusing the publish.
function venueKey(venue: string) {
  return venue
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// ADP: the duplicate-listing check. The organiser is told that another listing
// exists, not whose it is. The title form is for a caller that already sees
// every event, such as the tests.
export function venueDayWarning(
  event: { id: string; venue: string; startsAt: Date },
  neighbours: VenueNeighbour[],
  showTitles = false,
): string | null {
  const key = venueKey(event.venue);
  const day = sastDayWindow(event.startsAt).start.getTime();

  const matches = key
    ? neighbours.filter(
        (row) =>
          row.id !== event.id &&
          venueKey(row.venue) === key &&
          sastDayWindow(row.startsAt).start.getTime() === day,
      )
    : [];

  if (matches.length === 0) {
    return null;
  }

  const listed =
    matches.length === 1
      ? "Another event is already listed"
      : `${matches.length} other events are already listed`;
  const when = `at ${event.venue} on ${formatDate(event.startsAt)}`;

  return showTitles
    ? `${listed} ${when}: ${matches.map((row) => `"${row.title}"`).join(", ")}. Cancel one of them if it is the same event.`
    : `${listed} ${when}. Check that you are not selling the same event twice.`;
}

// One indexed day of other events; the venue comparison itself stays in the
// rule above, which is also what the tests call.
async function sameDayEvents(
  event: { id: string; startsAt: Date },
  db: Pick<typeof prisma, "event">,
) {
  const { start, end } = sastDayWindow(event.startsAt);

  return db.event.findMany({
    where: {
      id: { not: event.id },
      status: { not: "cancelled" },
      startsAt: { gte: start, lt: end },
    },
    select: { id: true, title: true, venue: true, startsAt: true },
  });
}

export async function publishEvent(user: SessionUser, eventId: string) {
  requireOrganiser(user, "publish an event");

  // The seat counts the blockers read are read in the publishing transaction,
  // so a quantity changed by another tab is seen before the status flips.
  return prisma.$transaction(async (tx) => {
    const event = await findEditableEvent(
      user,
      eventId,
      tx,
      "A cancelled event cannot be published.",
    );
    if (event.status === "published") {
      return { id: event.id, warning: null };
    }

    const blockers = publishBlockers(event);
    if (blockers.length > 0) {
      throw new RuleError(blockers[0]);
    }

    // Read in the publishing transaction, so a listing added between the page
    // load and the button is still seen. Returned, never thrown: a warning must
    // not become a blocker.
    const warning = venueDayWarning(event, await sameDayEvents(event, tx));

    await tx.event.update({
      where: { id: event.id },
      data: { status: "published" },
    });
    return { id: event.id, warning };
  });
}

// BR-13: an event is cancelled, never deleted, because a used ticket has to
// keep pointing at something. The tickets are marked cancelled so they stop
// working at the door, and every row stays. Shared by the organiser's own
// cancel and the admin's, so the two cannot drift apart.
export async function cancelEventRecord(eventId: string) {
  await prisma.$transaction(async (tx) => {
    // Read before the status change so each ticket keeps whether it was unused
    // or had already been through the door.
    const tickets = await tx.ticket.findMany({
      where: { eventId, status: { in: ["valid", "used"] } },
      select: {
        id: true,
        status: true,
        pricePaidCents: true,
        paymentId: true,
      },
    });

    await tx.event.update({
      where: { id: eventId },
      data: { status: "cancelled" },
    });
    await tx.ticket.updateMany({
      where: { eventId, status: "valid" },
      data: { status: "cancelled" },
    });

    // Unused paid seats are refunded. A ticket already used at the door is an
    // explicit no-refund: the person attended, and the ticket history keeps
    // that fact while the payment explains the decision.
    for (const ticket of tickets) {
      if (!ticket.paymentId || ticket.pricePaidCents <= 0) {
        continue;
      }
      const used = ticket.status === "used";
      await recordRefund(tx, {
        paymentId: ticket.paymentId,
        ticketId: ticket.id,
        amountCents: used ? 0 : ticket.pricePaidCents,
        status: used ? "no_refund" : "refunded",
        reason: used
          ? "The event was cancelled, but this ticket was already used at the door, so no refund is due."
          : "The organiser cancelled the event; this unused ticket was refunded.",
      });
    }
  });
}

export async function cancelEvent(user: SessionUser, eventId: string) {
  requireOrganiser(user, "cancel an event");

  const event = await findOwnedEvent(user, eventId);
  if (!event) {
    throw new RuleError("That event does not exist.");
  }
  if (event.status === "cancelled") {
    return event.id;
  }

  await cancelEventRecord(event.id);
  return event.id;
}

export async function soldByType(eventId: string) {
  const rows = await prisma.ticket.groupBy({
    by: ["ticketTypeId"],
    where: { eventId, status: { in: ["valid", "used"] } },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [row.ticketTypeId, row._count._all]));
}

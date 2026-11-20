import { RuleError, cancelEventRecord } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/session";

// US-22 and US-23. Everything an admin can do is checked here, not in the page,
// so a form posted by hand gets the same answer as the button.
export const ROLES = ["attendee", "organiser", "admin"] as const;
export type Role = (typeof ROLES)[number];

export function isAdmin(user: Pick<SessionUser, "role">) {
  return user.role === "admin";
}

function requireAdmin(user: SessionUser) {
  if (!isAdmin(user)) {
    throw new RuleError("Only an admin can do that.");
  }
}

// One page of the admin tables at a time; the page size is shared so the two
// lists agree about how long a page is.
export const ADMIN_PAGE_SIZE = 10;

function pageIndex(page: number) {
  return Number.isInteger(page) && page >= 0 ? page : 0;
}

export async function listUsers(user: SessionUser, page = 0) {
  requireAdmin(user);
  return prisma.user.findMany({
    orderBy: [{ role: "asc" }, { name: "asc" }],
    skip: pageIndex(page) * ADMIN_PAGE_SIZE,
    take: ADMIN_PAGE_SIZE,
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      createdAt: true,
    },
  });
}

export async function countUsers(user: SessionUser) {
  requireAdmin(user);
  return prisma.user.count();
}

export async function setUserRole(
  user: SessionUser,
  userId: string,
  role: string,
) {
  requireAdmin(user);

  if (!ROLES.includes(role as Role)) {
    throw new RuleError("That is not a role this system has.");
  }

  // Changing your own role is how an admin locks the last admin out of the
  // admin screens, so it is refused rather than confirmed.
  if (userId === user.id) {
    throw new RuleError("You cannot change your own role. Ask another admin.");
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  if (!target) {
    throw new RuleError("That user does not exist.");
  }

  await prisma.user.update({ where: { id: target.id }, data: { role } });
  return target.id;
}

export async function setUserActive(
  user: SessionUser,
  userId: string,
  active: boolean,
) {
  requireAdmin(user);

  if (userId === user.id) {
    throw new RuleError("You cannot deactivate your own account.");
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  if (!target) {
    throw new RuleError("That user does not exist.");
  }

  await prisma.user.update({ where: { id: target.id }, data: { isActive: active } });
  return target.id;
}

// The sold figure is counted in the database. Loading every ticket to count it
// in JavaScript made the page grow with total sales rather than with events.
export async function listAllEvents(user: SessionUser, page = 0) {
  requireAdmin(user);
  return prisma.event.findMany({
    orderBy: [{ startsAt: "desc" }],
    skip: pageIndex(page) * ADMIN_PAGE_SIZE,
    take: ADMIN_PAGE_SIZE,
    select: {
      id: true,
      title: true,
      venue: true,
      startsAt: true,
      endsAt: true,
      status: true,
      capacity: true,
      organiser: { select: { name: true, email: true } },
      _count: {
        select: { tickets: { where: { status: { in: ["valid", "used"] } } } },
      },
    },
  });
}

export async function countEvents(user: SessionUser) {
  requireAdmin(user);
  return prisma.event.count();
}

// US-23: an admin reaches every event, not only their own, but cancelling does
// the same thing it does for an organiser: the event is marked cancelled and
// its valid tickets are marked cancelled. Used tickets are left alone, because
// they are a record of someone actually being let in.
export async function cancelEventAsAdmin(user: SessionUser, eventId: string) {
  requireAdmin(user);

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, status: true },
  });
  if (!event) {
    throw new RuleError("That event does not exist.");
  }
  if (event.status === "cancelled") {
    return event.id;
  }

  await cancelEventRecord(event.id);
  return event.id;
}

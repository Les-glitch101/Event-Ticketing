import { findOwnedEvent, RuleError } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/session";

export type DiscountInput = {
  code: string;
  kind: "percent" | "amount";
  // Percent is a whole number; amount is in cents, like every other price.
  value: number;
  maxUses: number | null;
  expiresAt: Date | null;
};

export function listDiscountCodes(eventId: string) {
  return prisma.discountCode.findMany({
    where: { eventId },
    orderBy: [{ createdAt: "desc" }],
  });
}

// BR-12 comes first: the event lookup is scoped by owner, so another
// organiser's event is not found rather than found and then refused.
export async function createDiscountCode(
  user: SessionUser,
  eventId: string,
  input: DiscountInput,
) {
  const event = await findOwnedEvent(user, eventId);
  if (!event) {
    throw new RuleError("That event does not exist.");
  }
  if (event.status === "cancelled") {
    throw new RuleError("A cancelled event cannot take discount codes.");
  }
  if (input.expiresAt && input.expiresAt <= new Date()) {
    throw new RuleError("The expiry has to be in the future.");
  }

  try {
    return await prisma.discountCode.create({
      data: {
        eventId: event.id,
        code: input.code,
        kind: input.kind,
        value: input.value,
        maxUses: input.maxUses,
        expiresAt: input.expiresAt,
      },
    });
  } catch (error) {
    // The unique index on (eventId, code) is the real guard against two of the
    // same code on one event.
    if ((error as { code?: string }).code === "P2002") {
      throw new RuleError(`"${input.code}" is already a code on this event.`);
    }
    throw error;
  }
}

export async function setDiscountActive(
  user: SessionUser,
  eventId: string,
  codeId: string,
  isActive: boolean,
) {
  const event = await findOwnedEvent(user, eventId);
  if (!event) {
    throw new RuleError("That event does not exist.");
  }

  const code = await prisma.discountCode.findFirst({
    where: { id: codeId, eventId: event.id },
    select: { id: true },
  });
  if (!code) {
    throw new RuleError("That discount code is not on this event.");
  }

  await prisma.discountCode.update({
    where: { id: code.id },
    data: { isActive },
  });
}

// A code is usable only when it is switched on, inside its dates and under its
// use limit. Used by the organiser list now and by booking later, so the two
// cannot disagree about what "active" means.
export function discountStatus(
  code: {
    isActive: boolean;
    expiresAt: Date | null;
    maxUses: number | null;
    usedCount: number;
  },
  now = new Date(),
) {
  if (!code.isActive) {
    return "off" as const;
  }
  if (code.expiresAt && code.expiresAt <= now) {
    return "expired" as const;
  }
  if (code.maxUses !== null && code.usedCount >= code.maxUses) {
    return "used_up" as const;
  }
  return "active" as const;
}

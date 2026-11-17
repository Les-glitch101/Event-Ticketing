import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";

// Simulated money movement only: a refund row is the record, not a gateway
// call. One row belongs to one ticket, and ticketId is unique, so a repeated
// cancel or a second event cancel cannot refund the same seat twice.
export function generateRefundReference() {
  return `REF-${randomBytes(5).toString("hex").toUpperCase()}`;
}

export type RefundInput = {
  paymentId: string;
  ticketId: string;
  amountCents: number;
  status: "refunded" | "no_refund";
  reason: string;
};

export function recordRefund(
  tx: Prisma.TransactionClient,
  input: RefundInput,
) {
  return tx.refund.upsert({
    where: { ticketId: input.ticketId },
    create: {
      reference: generateRefundReference(),
      paymentId: input.paymentId,
      ticketId: input.ticketId,
      amountCents: input.status === "refunded" ? input.amountCents : 0,
      status: input.status,
      reason: input.reason,
    },
    // An existing decision for this ticket is final. This is what makes a
    // repeated cancellation idempotent.
    update: {},
  });
}

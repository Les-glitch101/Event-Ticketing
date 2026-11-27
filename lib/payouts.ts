// When an organiser would be paid, as a pure function so the rule can be
// checked without a database or a page. Sales stop when the event starts (the
// public list and the booking rule both require a future start), so the start
// time is the settlement point.
//
// Nothing moves: the state is what a settlement would have done.
export type PayoutState = "no_account" | "holding" | "released";

export type PayoutSummary = {
  state: PayoutState;
  amountCents: number;
  releasedAt: Date | null;
};

export function payoutSummary(input: {
  startsAt: Date;
  revenueCents: number;
  refundedCents: number;
  hasAccount: boolean;
  now?: Date;
}): PayoutSummary {
  const now = input.now ?? new Date();
  // Refunds can exceed revenue after an event-wide cancellation, and a negative
  // payout is not a thing: it is zero.
  const amountCents = Math.max(input.revenueCents - input.refundedCents, 0);

  if (!input.hasAccount) {
    return { state: "no_account", amountCents, releasedAt: null };
  }
  if (now.getTime() >= input.startsAt.getTime()) {
    return { state: "released", amountCents, releasedAt: input.startsAt };
  }
  return { state: "holding", amountCents, releasedAt: null };
}

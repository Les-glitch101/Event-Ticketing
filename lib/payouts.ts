// When an organiser would be paid, as a pure function so the rule can be
// checked without a database or a page. Sales stop when the event starts (the
// public list and the booking rule both require a future start), so the start
// time is the settlement point.
//
// The figure passed in is the event's revenue as the dashboard counts it: valid
// and used tickets only. A cancelled seat is already out of that total and its
// refund is recorded against the payment, so subtracting refunds again here took
// the same money off twice — a three-seat booking with one seat refunded
// reported two thirds of what the organiser actually keeps. The amount is
// therefore the net revenue it is given, not that figure less the refunds.
//
// Nothing moves: the state is what a settlement would have done.
export type PayoutState = "no_account" | "holding" | "released";

export type PayoutSummary = {
  state: PayoutState;
  amountCents: number;
};

export function payoutSummary(input: {
  startsAt: Date;
  netRevenueCents: number;
  hasAccount: boolean;
  now?: Date;
}): PayoutSummary {
  const now = input.now ?? new Date();
  // A negative payout is not a thing: it is zero.
  const amountCents = Math.max(input.netRevenueCents, 0);

  if (!input.hasAccount) {
    return { state: "no_account", amountCents };
  }
  if (now.getTime() >= input.startsAt.getTime()) {
    return { state: "released", amountCents };
  }
  return { state: "holding", amountCents };
}

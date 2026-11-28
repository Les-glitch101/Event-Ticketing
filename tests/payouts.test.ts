import { describe, expect, it } from "vitest";

import { payoutSummary } from "@/lib/payouts";

const EVENT_START = new Date("2026-11-20T17:00:00.000Z");

describe("payout summary", () => {
  // The dashboard's revenue counts valid and used tickets only, so a refunded
  // seat is already out of it and the payout must not take the refund off a
  // second time: three seats at R120 with one refunded is R216 kept, and the
  // payout used to report R108.
  it("holds the net amount after a partial refund, without subtracting it twice", () => {
    const payout = payoutSummary({
      startsAt: EVENT_START,
      netRevenueCents: 21_600,
      hasAccount: true,
      now: new Date(EVENT_START.getTime() - 60_000),
    });

    expect(payout.state).toBe("holding");
    expect(payout.amountCents).toBe(21_600);
  });

  it("releases on the start time, which is when sales close", () => {
    const payout = payoutSummary({
      startsAt: EVENT_START,
      netRevenueCents: 72_000,
      hasAccount: true,
      now: EVENT_START,
    });

    expect(payout.state).toBe("released");
    expect(payout.amountCents).toBe(72_000);
  });

  it("reports no account even after sales have closed", () => {
    const payout = payoutSummary({
      startsAt: EVENT_START,
      netRevenueCents: 72_000,
      hasAccount: false,
      now: new Date(EVENT_START.getTime() + 86_400_000),
    });

    expect(payout.state).toBe("no_account");
  });

  it("never reports a negative payout after a full refund", () => {
    const payout = payoutSummary({
      startsAt: EVENT_START,
      netRevenueCents: 0,
      hasAccount: true,
      now: new Date(EVENT_START.getTime() + 60_000),
    });

    expect(payout.amountCents).toBe(0);
    expect(payout.state).toBe("released");
  });
});

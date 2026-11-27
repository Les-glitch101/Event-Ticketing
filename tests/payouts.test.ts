import { describe, expect, it } from "vitest";

import { payoutSummary } from "@/lib/payouts";

const EVENT_START = new Date("2026-11-20T17:00:00.000Z");

describe("payout summary", () => {
  it("holds the net amount until the event starts", () => {
    const payout = payoutSummary({
      startsAt: EVENT_START,
      revenueCents: 72_000,
      refundedCents: 12_000,
      hasAccount: true,
      now: new Date(EVENT_START.getTime() - 60_000),
    });

    expect(payout.state).toBe("holding");
    expect(payout.amountCents).toBe(60_000);
    expect(payout.releasedAt).toBeNull();
  });

  it("releases on the start time, which is when sales close", () => {
    const payout = payoutSummary({
      startsAt: EVENT_START,
      revenueCents: 72_000,
      refundedCents: 0,
      hasAccount: true,
      now: EVENT_START,
    });

    expect(payout.state).toBe("released");
    expect(payout.amountCents).toBe(72_000);
    expect(payout.releasedAt).toEqual(EVENT_START);
  });

  it("reports no account even after sales have closed", () => {
    const payout = payoutSummary({
      startsAt: EVENT_START,
      revenueCents: 72_000,
      refundedCents: 0,
      hasAccount: false,
      now: new Date(EVENT_START.getTime() + 86_400_000),
    });

    expect(payout.state).toBe("no_account");
    expect(payout.releasedAt).toBeNull();
  });

  it("never reports a negative payout after a full refund", () => {
    const payout = payoutSummary({
      startsAt: EVENT_START,
      revenueCents: 12_000,
      refundedCents: 12_000,
      hasAccount: true,
      now: new Date(EVENT_START.getTime() + 60_000),
    });

    expect(payout.amountCents).toBe(0);
    expect(payout.state).toBe("released");
  });
});

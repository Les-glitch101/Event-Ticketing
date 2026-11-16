import { describe, expect, it } from "vitest";

import {
  generateOtp,
  isOtpExpired,
  maskEmail,
  secondsUntilResend,
} from "@/lib/otp";

describe("generateOtp", () => {
  it("always produces six digits, including leading zeroes", () => {
    for (let i = 0; i < 200; i += 1) {
      expect(generateOtp()).toMatch(/^\d{6}$/);
    }
  });

  it("does not repeat in a short run", () => {
    const codes = new Set(Array.from({ length: 50 }, () => generateOtp()));
    expect(codes.size).toBeGreaterThan(40);
  });
});

describe("isOtpExpired", () => {
  const now = new Date("2026-11-14T12:00:00Z");

  it("accepts a code that still has time", () => {
    expect(isOtpExpired(new Date("2026-11-14T12:05:00Z"), now)).toBe(false);
  });

  it("rejects a code whose time has passed", () => {
    expect(isOtpExpired(new Date("2026-11-14T11:59:00Z"), now)).toBe(true);
  });

  it("rejects a code at the exact expiry moment", () => {
    expect(isOtpExpired(now, now)).toBe(true);
  });
});

describe("maskEmail", () => {
  it("keeps the first letter and the domain", () => {
    expect(maskEmail("leslesiamo@gmail.com")).toBe("l•••••••••@gmail.com");
  });

  it("hides a short name completely after its first letter", () => {
    expect(maskEmail("ab@example.com")).toBe("a•••@example.com");
  });
});

describe("secondsUntilResend", () => {
  const now = new Date("2026-11-14T12:00:00Z");

  it("starts at the full cooldown", () => {
    expect(secondsUntilResend(now, 60, now)).toBe(60);
  });

  it("counts down as time passes", () => {
    expect(
      secondsUntilResend(new Date("2026-11-14T11:59:40Z"), 60, now),
    ).toBe(40);
  });

  it("never goes below zero", () => {
    expect(
      secondsUntilResend(new Date("2026-11-14T11:55:00Z"), 60, now),
    ).toBe(0);
  });
});

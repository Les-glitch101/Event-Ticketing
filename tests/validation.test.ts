import { describe, expect, it } from "vitest";

import {
  discountCodeSchema,
  eventSchema,
  passwordSchema,
  registerSchema,
} from "@/lib/validation";

const base = {
  name: "Thandi Mokoena",
  email: "thandi@example.com",
  password: "Password123!",
};

function parse(phone: string) {
  return registerSchema.safeParse({ ...base, phone });
}

describe("discountCodeSchema", () => {
  const base = {
    code: "student20",
    kind: "percent" as const,
    value: "20",
    maxUses: "",
    expiresAt: "",
  };

  it("uppercases the code so the same code cannot exist twice", () => {
    const result = discountCodeSchema.safeParse(base);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.code).toBe("STUDENT20");
    }
  });

  it("accepts a whole percentage between 1 and 100", () => {
    expect(discountCodeSchema.safeParse(base).success).toBe(true);
    expect(
      discountCodeSchema.safeParse({ ...base, value: "100" }).success,
    ).toBe(true);
  });

  it("rejects a percentage outside 1 to 100", () => {
    expect(discountCodeSchema.safeParse({ ...base, value: "0" }).success).toBe(
      false,
    );
    expect(
      discountCodeSchema.safeParse({ ...base, value: "101" }).success,
    ).toBe(false);
  });

  it("accepts a rand amount for an amount code", () => {
    const result = discountCodeSchema.safeParse({
      ...base,
      kind: "amount",
      value: "20.50",
    });

    expect(result.success).toBe(true);
  });

  it("rejects characters that would be awkward to type", () => {
    expect(
      discountCodeSchema.safeParse({ ...base, code: "STUDENT 20!" }).success,
    ).toBe(false);
  });
});

describe("passwordSchema", () => {
  it("accepts a password with a letter and a number", () => {
    expect(passwordSchema.safeParse("Password123!").success).toBe(true);
  });

  it("rejects fewer than ten characters", () => {
    expect(passwordSchema.safeParse("Pass12").success).toBe(false);
  });

  it("rejects a password with no number", () => {
    expect(passwordSchema.safeParse("PasswordOnly").success).toBe(false);
  });

  it("rejects a password with no letter", () => {
    expect(passwordSchema.safeParse("1234567890").success).toBe(false);
  });
});

describe("registerSchema cell number", () => {
  it("stores a local number in international form", () => {
    const result = parse("082 123 4567");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.phone).toBe("+27821234567");
    }
  });

  it("accepts a number already given in international form", () => {
    const result = parse("+27 82 123 4567");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.phone).toBe("+27821234567");
    }
  });

  it("ignores dashes and brackets around the digits", () => {
    const result = parse("(082)-123-4567");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.phone).toBe("+27821234567");
    }
  });

  it("rejects a landline number", () => {
    const result = parse("011 555 0100");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toContain("South African cell");
    }
  });

  it("rejects a number that is too short", () => {
    expect(parse("082 123").success).toBe(false);
  });

  it("asks for a number when the box is left empty", () => {
    const result = parse("");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toContain("Enter your cell number");
    }
  });
});

describe("eventSchema location", () => {
  const event = {
    title: "Jazz Night",
    venue: "The Lab, Braamfontein",
    location: "1 Juta Street, Braamfontein",
    description: "",
    startsAt: "2026-12-01T19:00",
    endsAt: "2026-12-01T23:00",
    capacity: "50",
  };

  it("requires a street address, not just a venue name", () => {
    const result = eventSchema.safeParse({ ...event, location: "" });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toMatch(/street address/);
    }
  });

  it("accepts a looked-up or typed address", () => {
    const result = eventSchema.safeParse(event);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.location).toBe("1 Juta Street, Braamfontein");
    }
  });
});

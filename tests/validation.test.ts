import { describe, expect, it } from "vitest";

import { registerSchema } from "@/lib/validation";

const base = {
  name: "Thandi Mokoena",
  email: "thandi@example.com",
  password: "Password123!",
};

function parse(phone: string) {
  return registerSchema.safeParse({ ...base, phone });
}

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

import { z } from "zod";

import { SA_BANKS } from "@/lib/bank-rules";
import { parseSastDateTime } from "@/lib/datetime";

// Deliberately simple. The server checks the shape of the address; only a real
// delivery test proves an address exists, and this project never emails anyone.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Shared by the actions so a Zod refusal becomes the same shape as the form
// fields. Only the first message per field is kept, because two messages under
// one input is noise.
export function fieldErrorsFrom(issues: { path: PropertyKey[]; message: string }[]) {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "form");
    if (!errors[key]) {
      errors[key] = issue.message;
    }
  }
  return errors;
}

// Cell numbers are stored in international form so they can be handed to an
// a messaging provider later without guessing the country. Spaces, dashes and brackets
// are typed by people, so they are removed before the shape is checked.
const SA_MOBILE = /^(\+27|0)[6-8]\d{8}$/;

export const phoneSchema = z
  .string()
  .trim()
  .min(1, "Enter your cell number, for example 082 123 4567.")
  .transform((value) => value.replace(/[\s()-]/g, ""))
  .refine(
    (value) => SA_MOBILE.test(value),
    "Enter a South African cell number, for example 082 123 4567.",
  )
  .transform((value) =>
    value.startsWith("0") ? `+27${value.slice(1)}` : value,
  );

// Shared by registration and the password change form, so the two can never
// drift into different rules.
export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(72, "Use 72 characters or fewer, because bcrypt ignores the rest.")
  .regex(/[A-Za-z]/, "Include at least one letter.")
  .regex(/[0-9]/, "Include at least one number.");

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Enter the name you want on the ticket.")
    .max(80, "Keep the name under 80 characters."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(200, "That email address is too long.")
    .regex(EMAIL, "Enter a valid email address, for example you@example.com."),
  phone: phoneSchema,
  password: passwordSchema,
});

export const signInSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .regex(EMAIL, "Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});

// US-04. The date and time strings are checked for shape here and converted
// from Johannesburg time in the action, because the conversion needs the
// comparison between the two values as well.
export const eventSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, "Give the event a name of at least 3 characters.")
    .max(120, "Keep the name under 120 characters."),
  venue: z
    .string()
    .trim()
    .min(3, "Where is it happening?")
    .max(120, "Keep the venue under 120 characters."),
  // Required: the venue name alone does not tell anyone which door to use. The
  // form offers a lookup, but a typed address is just as good.
  location: z
    .string()
    .trim()
    .min(3, "Enter the street address for the venue, or use Find address.")
    .max(200, "Keep the location under 200 characters."),
  description: z
    .string()
    .trim()
    .max(2000, "Keep the description under 2000 characters.")
    .default(""),
  startsAt: z.string().trim().min(1, "Choose the date and time the doors open."),
  endsAt: z.string().trim().min(1, "Choose the date and time the event ends."),
  capacity: z.coerce
    .number()
    .int("Use a whole number of seats.")
    .min(1, "An event needs at least one seat.")
    .max(1000, "The brief caps an event at 1000 seats."),
});

// The student email is checked for shape here and then proven by a one-time
// code. The example is an institution address, but the OTP is what makes the
// address belong to the person submitting it.
export const studentEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(200, "That student email address is too long.")
  .regex(
    EMAIL,
    "Enter a student email address, for example lesiamo@ctutraining.co.za.",
  );

// US-05. The price arrives as rand because that is what an organiser types, and
// is converted to whole cents here so money is never a float. The pattern is
// checked before the multiplication rather than after rounding.
export const ticketTypeSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give the ticket type a name, for example Standard.")
    .max(60, "Keep the name under 60 characters."),
  price: z
    .string()
    .trim()
    .min(1, "Enter a price, or 0 for a free ticket.")
    .transform((value) => value.replace(/^r\s*/i, "").replace(",", "."))
    .pipe(
      z
        .string()
        .regex(
          /^\d{1,5}(\.\d{1,2})?$/,
          "Enter rand and cents, like 120 or 120.50.",
        ),
    )
    .transform((value) => {
      const [rands, cents = ""] = value.split(".");
      return Number(rands) * 100 + Number(cents.padEnd(2, "0"));
    }),
  quantity: z.coerce
    .number()
    .int("Use a whole number of seats.")
    .min(1, "Set aside at least one seat.")
    .max(1000, "The brief caps an event at 1000 seats."),
  requiresStudentVerification: z.boolean().default(false),
});

// Discount codes are compared in uppercase, so the same code typed in lower
// case lands on the same row instead of creating a second one. The percent and
// amount rules differ, which is why the value is checked after the kind is
// known rather than by one pattern.
export const discountCodeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(3, "Use at least 3 characters.")
      .max(24, "Keep the code under 24 characters.")
      .regex(/^[A-Z0-9-]+$/, "Use letters, numbers and dashes only."),
    kind: z.enum(["percent", "amount"]),
    value: z.string().trim().min(1, "Enter the discount."),
    maxUses: z.string().trim().default(""),
    expiresAt: z.string().trim().default(""),
  })
  .superRefine((data, ctx) => {
    if (data.kind === "percent") {
      const percent = Number(data.value);
      if (!Number.isInteger(percent) || percent < 1 || percent > 100) {
        ctx.addIssue({
          code: "custom",
          path: ["value"],
          message: "Enter a whole percentage from 1 to 100.",
        });
      }
    } else {
      const amount = data.value.replace(",", ".");
      if (!/^\d{1,5}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
        ctx.addIssue({
          code: "custom",
          path: ["value"],
          message: "Enter an amount in rand, like 20 or 20.50.",
        });
      }
    }

    if (data.maxUses) {
      const uses = Number(data.maxUses);
      if (!Number.isInteger(uses) || uses < 1 || uses > 100_000) {
        ctx.addIssue({
          code: "custom",
          path: ["maxUses"],
          message: "Use a whole number of uses, or leave it blank.",
        });
      }
    }

    if (data.expiresAt && !parseSastDateTime(data.expiresAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["expiresAt"],
        message: "Enter a date and time, or leave it blank.",
      });
    }
  });

// US-09. The upper limit is six here as well as in lib/booking.ts, so a typo in
// the form gets a field message before the transaction is opened at all.
export const bookingSchema = z.object({
  ticketTypeId: z.string().trim().min(1, "Choose a ticket type."),
  discountCode: z
    .string()
    .trim()
    .toUpperCase()
    .max(24, "Keep the code under 24 characters.")
    .default("")
    .refine(
      (value) => value === "" || /^[A-Z0-9-]{3,24}$/.test(value),
      "Use letters, numbers and dashes only.",
    ),
  quantity: z.coerce
    .number()
    .int("Use a whole number of tickets.")
    .min(1, "Book at least one ticket.")
    .max(6, "A single booking is limited to 6 tickets."),
});

// A bank account is typed in full once, checked for shape here, and reduced
// to its last four digits by lib/bank-accounts.ts. The list of banks is the
// same one the select box renders, so the two cannot drift.
export const bankDetailsSchema = z.object({
  bankName: z.enum(SA_BANKS, { message: "Choose your bank." }),
  accountHolder: z
    .string()
    .trim()
    .min(2, "Enter the account holder's name.")
    .max(80, "Keep the account holder's name under 80 characters."),
  accountNumber: z
    .string()
    .trim()
    .transform((value) => value.replace(/\s/g, ""))
    .refine(
      (value) => /^\d{6,13}$/.test(value),
      "Use the account number's digits only, 6 to 13 of them.",
    ),
  branchCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "A branch code is six digits."),
});

export type BankDetailsSchemaInput = z.infer<typeof bankDetailsSchema>;

export type RegisterInput = z.infer<typeof registerSchema>;
export type SignInInput = z.infer<typeof signInSchema>;
export type EventSchemaInput = z.infer<typeof eventSchema>;
export type TicketTypeSchemaInput = z.infer<typeof ticketTypeSchema>;

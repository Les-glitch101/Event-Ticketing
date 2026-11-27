import { beforeEach, describe, expect, it, vi } from "vitest";

import { requestBankDetails } from "@/lib/bank-accounts";
import { payReservationAction } from "@/lib/actions/tickets";
import { reserveTickets } from "@/lib/booking";
import { resetRateLimits } from "@/lib/rate-limit";
import { createToken } from "@/lib/session";

import {
  makeEvent,
  makeType,
  makeUser,
  prisma,
  resetDb,
} from "./helpers";

const { redirectMock, cookieState } = vi.hoisted(() => ({
  redirectMock: vi.fn((path: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${path};307;`,
    });
  }),
  cookieState: { token: null as string | null },
}));

vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      cookieState.token ? { name, value: cookieState.token } : undefined,
  }),
}));

beforeEach(async () => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("SENDGRID_API_KEY", "");
  vi.stubEnv("EMAIL_FROM", "");
  await resetDb();
  resetRateLimits();
  cookieState.token = null;
  redirectMock.mockClear();
});

const TYPED = {
  bankName: "FNB",
  accountHolder: "Thandi Mokoena",
  accountNumber: "62123456789",
  branchCode: "250655",
};

// A published event with one paid seat, held by the signed-in attendee.
async function heldBooking() {
  const organiser = await makeUser("organiser");
  const attendee = await makeUser("attendee");
  const event = await makeEvent(organiser, { status: "published" });
  const type = await makeType(event.id, { quantity: 5, priceCents: 15_000 });
  const { reference } = await reserveTickets(attendee, event.id, type.id, 1);
  cookieState.token = await createToken(attendee.id);
  return { attendee, reference };
}

function checkoutForm(reference: string, entries: Record<string, string>) {
  const form = new FormData();
  form.set("reference", reference);
  for (const [key, value] of Object.entries(entries)) {
    form.set(key, value);
  }
  return form;
}

async function paymentFor(reference: string) {
  return prisma.payment.findUnique({ where: { reference } });
}

describe("paying with banking details", () => {
  it("pays from typed details without saving them", async () => {
    const { attendee, reference } = await heldBooking();

    await expect(
      payReservationAction(checkoutForm(reference, TYPED)),
    ).rejects.toThrow("NEXT_REDIRECT");

    const payment = await paymentFor(reference);
    expect(payment?.status).toBe("paid");
    expect(payment?.bankName).toBe("FNB");
    expect(payment?.bankLast4).toBe("6789");
    expect(await prisma.ticket.count({ where: { paymentId: payment!.id } })).toBe(1);
    expect(
      await prisma.bankAccountVerification.findUnique({
        where: { userId: attendee.id },
      }),
    ).toBeNull();
    expect(await prisma.bankAccount.findUnique({ where: { userId: attendee.id } })).toBeNull();
    const target = String(redirectMock.mock.calls.at(-1)?.[0]);
    expect(target.startsWith(`/receipts/${reference}?email=`)).toBe(true);
    expect(target).not.toContain("bank=");
  });

  it("asks for a code after paying when the details should be saved", async () => {
    const { attendee, reference } = await heldBooking();

    await expect(
      payReservationAction(checkoutForm(reference, { ...TYPED, saveBank: "1" })),
    ).rejects.toThrow("NEXT_REDIRECT");

    const target = String(redirectMock.mock.calls.at(-1)?.[0]);
    // No mail provider in tests, so the code takes the preview path.
    expect(target).toContain("&bank=preview");
    const pending = await prisma.bankAccountVerification.findUnique({
      where: { userId: attendee.id },
    });
    expect(pending?.accountLast4).toBe("6789");
    // The payment is already done; the account waits for the code.
    expect((await paymentFor(reference))?.status).toBe("paid");
    expect(await prisma.bankAccount.findUnique({ where: { userId: attendee.id } })).toBeNull();
  });

  it("pays from the saved account when one exists", async () => {
    const { attendee, reference } = await heldBooking();
    await requestBankDetails(attendee.id, TYPED);
    const pending = await prisma.bankAccountVerification.findUnique({
      where: { userId: attendee.id },
    });
    const { confirmBankDetails } = await import("@/lib/bank-accounts");
    await confirmBankDetails(attendee.id, pending!.previewCode!);

    await expect(
      payReservationAction(checkoutForm(reference, { useSaved: "1" })),
    ).rejects.toThrow("NEXT_REDIRECT");

    const payment = await paymentFor(reference);
    expect(payment?.status).toBe("paid");
    expect(payment?.bankLast4).toBe("6789");
    // Paying from the saved account does not start another code.
    expect(
      await prisma.bankAccountVerification.findUnique({
        where: { userId: attendee.id },
      }),
    ).toBeNull();
    expect(String(redirectMock.mock.calls.at(-1)?.[0])).not.toContain("bank=");
  });

  it("sends the attendee back for details when there is no saved account", async () => {
    const { reference } = await heldBooking();

    await expect(
      payReservationAction(checkoutForm(reference, { useSaved: "1" })),
    ).rejects.toThrow("NEXT_REDIRECT");

    const target = String(redirectMock.mock.calls.at(-1)?.[0]);
    expect(target).toContain(
      `/checkout/${reference}?problem=Add%20your%20banking%20details%20before%20paying.`,
    );
    expect((await paymentFor(reference))?.status).toBe("pending");
  });
});

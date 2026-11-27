import { beforeEach, describe, expect, it } from "vitest";

import {
  cancelBankDetails,
  confirmBankDetails,
  pendingBankDetails,
  requestBankDetails,
  resendBankCode,
  savedBankAccount,
} from "@/lib/bank-accounts";
import { RuleError } from "@/lib/events";

import { makeUser, prisma, resetDb } from "./helpers";

beforeEach(async () => {
  await resetDb();
});

const DETAILS = {
  bankName: "FNB",
  accountHolder: "Thandi Mokoena",
  accountNumber: "62123456789",
  branchCode: "250655",
};

// With no email provider configured the code is written to previewCode, which
// is the same development path the profile page shows. Tests read it there
// rather than mocking the mailer.
async function requestAndCode(userId: string, details = DETAILS) {
  await requestBankDetails(userId, details);
  const { pending } = await pendingBankDetails(userId);
  expect(pending?.previewCode).toMatch(/^\d{6}$/);
  return pending!.previewCode!;
}

describe("banking details", () => {
  it("keeps only the last four digits while the code is pending", async () => {
    const user = await makeUser("attendee");

    await requestBankDetails(user.id, DETAILS);

    const pending = await prisma.bankAccountVerification.findUnique({
      where: { userId: user.id },
    });
    expect(pending?.accountLast4).toBe("6789");
    expect(pending?.bankName).toBe("FNB");
    // The full number is nowhere: the column does not exist, and the account is
    // not saved until the code comes back.
    expect(JSON.stringify(pending)).not.toContain("62123456789");
    expect(await savedBankAccount(user.id)).toBeNull();
  });

  it("saves the account and drops the pending row when the code is right", async () => {
    const user = await makeUser("attendee");
    const code = await requestAndCode(user.id);

    const result = await confirmBankDetails(user.id, code);

    expect(result).toEqual({ ok: true });
    const saved = await savedBankAccount(user.id);
    expect(saved).toEqual({
      bankName: "FNB",
      accountHolder: "Thandi Mokoena",
      accountLast4: "6789",
      branchCode: "250655",
    });
    expect(
      await prisma.bankAccountVerification.findUnique({
        where: { userId: user.id },
      }),
    ).toBeNull();
  });

  it("saves nothing when the code is wrong, and counts the attempt", async () => {
    const user = await makeUser("attendee");
    const code = await requestAndCode(user.id);
    const wrong = code === "000000" ? "111111" : "000000";

    const result = await confirmBankDetails(user.id, wrong);

    expect(result).toEqual({ ok: false, error: "That code is not right." });
    expect(await savedBankAccount(user.id)).toBeNull();
    const pending = await prisma.bankAccountVerification.findUnique({
      where: { userId: user.id },
    });
    expect(pending?.attempts).toBe(1);
  });

  it("drops a pending change whose code has expired", async () => {
    const user = await makeUser("attendee");
    await requestBankDetails(user.id, DETAILS);
    await prisma.bankAccountVerification.update({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });

    const { pending, expiredDropped } = await pendingBankDetails(user.id);

    expect(pending).toBeNull();
    expect(expiredDropped).toBe(true);
    expect(
      await prisma.bankAccountVerification.findUnique({
        where: { userId: user.id },
      }),
    ).toBeNull();
  });

  // The "Send a new code" button can outlive the pending row: a second tab, or
  // a click after another tab confirmed. The action only reports RuleError to
  // the page, so the refusal has to arrive as one instead of an unhandled throw.
  it("refuses a resend when nothing is pending", async () => {
    const user = await makeUser("attendee");

    const error = await resendBankCode(user.id).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(RuleError);
    expect((error as Error).message).toBe(
      "No banking details are waiting for confirmation. Enter them again.",
    );
    expect(
      await prisma.bankAccountVerification.findUnique({
        where: { userId: user.id },
      }),
    ).toBeNull();
  });

  it("replaces the pending details rather than adding a second row", async () => {
    const user = await makeUser("organiser");
    await requestBankDetails(user.id, DETAILS);
    await requestBankDetails(user.id, { ...DETAILS, accountNumber: "99000111222" });

    const rows = await prisma.bankAccountVerification.findMany({
      where: { userId: user.id },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].accountLast4).toBe("1222");
  });

  it("spends a correct code once when two confirmations race", async () => {
    const user = await makeUser("attendee");
    const code = await requestAndCode(user.id);

    const [first, second] = await Promise.all([
      confirmBankDetails(user.id, code),
      confirmBankDetails(user.id, code),
    ]);

    expect([first.ok, second.ok].filter(Boolean)).toHaveLength(1);
    const saved = await savedBankAccount(user.id);
    expect(saved?.accountLast4).toBe("6789");
  });

  it("cancelling leaves the saved account as it was", async () => {
    const user = await makeUser("organiser");
    const code = await requestAndCode(user.id);
    await confirmBankDetails(user.id, code);

    await requestBankDetails(user.id, { ...DETAILS, accountNumber: "55555666666" });
    await cancelBankDetails(user.id);

    const saved = await savedBankAccount(user.id);
    expect(saved?.accountLast4).toBe("6789");
    expect(
      await prisma.bankAccountVerification.findUnique({
        where: { userId: user.id },
      }),
    ).toBeNull();
  });
});

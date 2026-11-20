import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  issueVerificationCode,
  verifyEmailCode,
} from "@/lib/email-verification";
import { issueResetCode, verifyResetCode } from "@/lib/password-reset";
import {
  submitStudentCardAndEmail,
  verifyStudentEmailCode,
} from "@/lib/student-verification";

import { makeUser, prisma, resetDb } from "./helpers";

const CARD_IMAGE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

beforeEach(async () => {
  // Keep the suite offline and make the development preview code readable.
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("SENDGRID_API_KEY", "");
  vi.stubEnv("EMAIL_FROM", "");
  await resetDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function emailCode(userId: string) {
  await issueVerificationCode(userId);
  const record = await prisma.emailVerification.findUniqueOrThrow({
    where: { userId },
    select: { previewCode: true },
  });
  expect(record.previewCode).toMatch(/^\d{6}$/);
  return record.previewCode!;
}

// Each case fires the same correct code twice through Promise.all. Before the
// conditional claim, the second request deleted a row the first had already
// deleted and Prisma threw P2025, which surfaced as a server error instead of a
// result. The assertion that matters is that both promises settle at all.
describe("one-time-code consumption", () => {
  it("spends an account email code once when it arrives twice at once", async () => {
    const user = await makeUser("attendee");
    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: null },
    });
    const code = await emailCode(user.id);

    const results = await Promise.all([
      verifyEmailCode(user.id, code),
      verifyEmailCode(user.id, code),
    ]);

    expect(results).toHaveLength(2);
    expect(results.some((result) => result.ok)).toBe(true);
    expect(
      await prisma.emailVerification.count({ where: { userId: user.id } }),
    ).toBe(0);
    const account = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { emailVerifiedAt: true },
    });
    expect(account.emailVerifiedAt).toBeInstanceOf(Date);

    // A third submission is an ordinary refusal, not an exception.
    await expect(verifyEmailCode(user.id, code)).resolves.toMatchObject({
      ok: false,
    });
  });

  it("spends a student email code once when it arrives twice at once", async () => {
    const user = await makeUser("attendee");
    await submitStudentCardAndEmail(user, {
      studentEmail: "race@ctutraining.co.za",
      cardImage: CARD_IMAGE,
    });
    const record = await prisma.studentEmailVerification.findUniqueOrThrow({
      where: { userId: user.id },
      select: { previewCode: true },
    });
    const code = record.previewCode!;

    const results = await Promise.all([
      verifyStudentEmailCode(user.id, code),
      verifyStudentEmailCode(user.id, code),
    ]);

    expect(results).toHaveLength(2);
    expect(results.some((result) => result.ok)).toBe(true);
    expect(
      await prisma.studentEmailVerification.count({
        where: { userId: user.id },
      }),
    ).toBe(0);
    const account = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        studentVerificationStatus: true,
        studentEmailVerifiedAt: true,
      },
    });
    expect(account.studentVerificationStatus).toBe("pending");
    expect(account.studentEmailVerifiedAt).toBeInstanceOf(Date);
  });

  it("spends a password reset code once when it arrives twice at once", async () => {
    const user = await makeUser("attendee");
    await issueResetCode(user.id);
    const record = await prisma.passwordReset.findUniqueOrThrow({
      where: { userId: user.id },
      select: { previewCode: true },
    });
    const code = record.previewCode!;

    const results = await Promise.all([
      verifyResetCode(user.id, code),
      verifyResetCode(user.id, code),
    ]);

    expect(results).toHaveLength(2);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(
      await prisma.passwordReset.count({ where: { userId: user.id } }),
    ).toBe(0);

    // The loser of the race and any later attempt get the generic refusal the
    // form already knows how to show.
    await expect(verifyResetCode(user.id, code)).resolves.toMatchObject({
      ok: false,
      error: /not right, or it has expired/,
    });
  });
});

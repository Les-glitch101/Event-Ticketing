import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { issueVerificationCode, verifyEmailCode } from "@/lib/email-verification";
import {
  submitStudentCardAndEmail,
  verifyStudentEmailCode,
} from "@/lib/student-verification";

import { makeUser, prisma, resetDb } from "./helpers";

const CARD_IMAGE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

beforeEach(async () => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("SENDGRID_API_KEY", "");
  vi.stubEnv("EMAIL_FROM", "");
  await resetDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function wrongCode(code: string) {
  return code === "000000" ? "000001" : "000000";
}

describe("one-time-code attempt limits", () => {
  it("caps parallel wrong account-email guesses", async () => {
    const user = await makeUser("attendee");
    await issueVerificationCode(user.id);
    const record = await prisma.emailVerification.findUniqueOrThrow({
      where: { userId: user.id },
      select: { previewCode: true },
    });

    await Promise.all(
      Array.from({ length: 6 }, () =>
        verifyEmailCode(user.id, wrongCode(record.previewCode!)),
      ),
    );

    await expect(
      verifyEmailCode(user.id, record.previewCode!),
    ).resolves.toMatchObject({ ok: false, error: /Too many attempts/ });
  });

  it("caps parallel wrong student-email guesses", async () => {
    const user = await makeUser("attendee");
    await submitStudentCardAndEmail(user, {
      studentEmail: "student-cap@ctutraining.co.za",
      cardImage: CARD_IMAGE,
    });
    const record = await prisma.studentEmailVerification.findUniqueOrThrow({
      where: { userId: user.id },
      select: { previewCode: true },
    });

    await Promise.all(
      Array.from({ length: 6 }, () =>
        verifyStudentEmailCode(user.id, wrongCode(record.previewCode!)),
      ),
    );

    await expect(
      verifyStudentEmailCode(user.id, record.previewCode!),
    ).resolves.toMatchObject({ ok: false, error: /Too many attempts/ });
  });
});

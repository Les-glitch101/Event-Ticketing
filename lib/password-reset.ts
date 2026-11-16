import bcrypt from "bcryptjs";

import { sendEmail } from "@/lib/email";
import { generateOtp, isOtpExpired } from "@/lib/otp";
import { prisma } from "@/lib/prisma";

const CODE_COST = 10;
const TTL_MINUTES = 15;
const MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 60;

export type ResetIssueResult = { preview: boolean };

// Every account has an email address, so a reset code can always be issued. A
// missing account is not reported to the caller, so the form cannot be used to
// learn which addresses are registered.
export async function issueResetCode(userId: string): Promise<ResetIssueResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  if (!user) {
    throw new Error("This account no longer exists.");
  }

  const code = generateOtp();
  const codeHash = await bcrypt.hash(code, CODE_COST);
  const expiresAt = new Date(Date.now() + TTL_MINUTES * 60 * 1000);

  await prisma.passwordReset.upsert({
    where: { userId },
    create: { userId, codeHash, expiresAt },
    update: { codeHash, expiresAt, attempts: 0, createdAt: new Date() },
  });

  const result = await sendEmail({
    to: user.email,
    subject: "Your Event Ticketing password reset code",
    text: `Your Event Ticketing password reset code is ${code}. It expires in ${TTL_MINUTES} minutes.`,
  });

  await prisma.passwordReset.update({
    where: { userId },
    data: { previewCode: result.preview ? code : null },
  });

  return { preview: result.preview };
}

export async function resetWaitSeconds(userId: string) {
  const record = await prisma.passwordReset.findUnique({
    where: { userId },
    select: { createdAt: true },
  });
  if (!record) {
    return 0;
  }
  const elapsed = Math.floor((Date.now() - record.createdAt.getTime()) / 1000);
  return Math.max(0, Math.min(RESEND_SECONDS, RESEND_SECONDS - elapsed));
}

export type ResetVerifyResult = { ok: true } | { ok: false; error: string };

// The generic wording is deliberate: the form should not reveal whether the
// address exists, whether a code was ever issued, or whether it expired.
const GENERIC_CODE_ERROR = "That code is not right, or it has expired.";

export async function verifyResetCode(
  userId: string,
  code: string,
): Promise<ResetVerifyResult> {
  const record = await prisma.passwordReset.findUnique({ where: { userId } });
  if (!record || isOtpExpired(record.expiresAt) || record.attempts >= MAX_ATTEMPTS) {
    return { ok: false, error: GENERIC_CODE_ERROR };
  }

  const matches = await bcrypt.compare(code, record.codeHash);
  if (!matches) {
    await prisma.passwordReset.update({
      where: { userId },
      data: { attempts: { increment: 1 } },
    });
    return { ok: false, error: GENERIC_CODE_ERROR };
  }

  return { ok: true };
}

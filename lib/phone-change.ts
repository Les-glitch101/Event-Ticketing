import bcrypt from "bcryptjs";

import { sendEmail } from "@/lib/email";
import {
  generateOtp,
  isOtpExpired,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_SECONDS,
  OTP_TTL_MINUTES,
  secondsUntilResend,
} from "@/lib/otp";
import { prisma } from "@/lib/prisma";

const CODE_COST = 10;
const RESEND_SECONDS = OTP_RESEND_SECONDS;

export type PhoneChangeIssueResult = { preview: boolean };

// The code goes to the address already on the account, never to the number being
// added: the point is to prove the person asking is the account holder. The
// pending number is stored on its own so a confirmed code cannot be replayed
// against a different number.
export async function requestPhoneChange(
  userId: string,
  phone: string,
): Promise<PhoneChangeIssueResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  if (!user) {
    throw new Error("This account no longer exists.");
  }

  const code = generateOtp();
  const codeHash = await bcrypt.hash(code, CODE_COST);
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

  await prisma.phoneChange.upsert({
    where: { userId },
    create: { userId, phone, codeHash, expiresAt },
    update: {
      phone,
      codeHash,
      expiresAt,
      attempts: 0,
      createdAt: new Date(),
      previewCode: null,
    },
  });

  const result = await sendEmail({
    to: user.email,
    subject: "Confirm the new cell number on your Event Ticketing account",
    text: `Your Event Ticketing code is ${code}. Enter it to change the cell number on your account to ${phone}. It expires in ${OTP_TTL_MINUTES} minutes.`,
  });

  // Only the development preview path keeps the code readable, and only so the
  // profile page can show it when no email provider is configured.
  await prisma.phoneChange.update({
    where: { userId },
    data: { previewCode: result.preview ? code : null },
  });

  return { preview: result.preview };
}

export type PendingPhoneChange = {
  phone: string;
  previewCode: string | null;
};

// A mistyped number, or a code the person never received, should not leave the
// profile stuck on a code form. Both a cancel and an expired code clear the
// pending row, and the page falls back to the number form.
export async function cancelPhoneChange(userId: string) {
  const removed = await prisma.phoneChange.deleteMany({ where: { userId } });
  return removed.count;
}

export async function pendingPhoneChange(
  userId: string,
): Promise<{ pending: PendingPhoneChange | null; expiredDropped: boolean }> {
  const record = await prisma.phoneChange.findUnique({
    where: { userId },
    select: { phone: true, previewCode: true, expiresAt: true },
  });
  if (!record) {
    return { pending: null, expiredDropped: false };
  }
  if (!isOtpExpired(record.expiresAt)) {
    const { phone, previewCode } = record;
    return { pending: { phone, previewCode }, expiredDropped: false };
  }

  // An expired code can never be entered successfully, so the row is dropped
  // here rather than kept as a form that can only fail.
  await prisma.phoneChange.deleteMany({
    where: { userId, expiresAt: { lte: new Date() } },
  });
  return { pending: null, expiredDropped: true };
}

export async function phoneChangeWaitSeconds(userId: string) {
  const record = await prisma.phoneChange.findUnique({
    where: { userId },
    select: { createdAt: true },
  });
  return record ? secondsUntilResend(record.createdAt, RESEND_SECONDS) : 0;
}

export type PhoneChangeResult = { ok: true } | { ok: false; error: string };

const NO_PENDING_ERROR =
  "No number is waiting for confirmation. Enter the new number again.";

export async function verifyPhoneChange(
  userId: string,
  code: string,
): Promise<PhoneChangeResult> {
  const record = await prisma.phoneChange.findUnique({ where: { userId } });
  if (!record) {
    return { ok: false, error: NO_PENDING_ERROR };
  }
  if (isOtpExpired(record.expiresAt)) {
    return {
      ok: false,
      error: "That code has expired. Enter the new number again.",
    };
  }
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    return { ok: false, error: "Too many attempts. Enter the new number again." };
  }

  const matches = await bcrypt.compare(code, record.codeHash);
  if (!matches) {
    // Increment atomically and only while under the cap, so parallel guesses
    // cannot overwrite each other's count.
    await prisma.phoneChange.updateMany({
      where: { userId, attempts: { lt: OTP_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    return { ok: false, error: "That code is not right." };
  }

  // Claim the row before writing the number, with the same conditional delete
  // the other one-time-code flows use: two correct submissions cannot both
  // apply, and the loser gets an answer rather than a Prisma P2025. The delete
  // and the number share one transaction, so a failed write cannot spend the
  // code without saving the number.
  const outcome = await prisma.$transaction(async (tx) => {
    const claimed = await tx.phoneChange.deleteMany({
      where: { userId, codeHash: record.codeHash },
    });
    if (claimed.count === 0) {
      const account = await tx.user.findUnique({
        where: { id: userId },
        select: { phone: true },
      });
      return account?.phone === record.phone;
    }

    await tx.user.update({
      where: { id: userId },
      data: { phone: record.phone },
    });
    return true;
  });

  return outcome ? { ok: true } : { ok: false, error: NO_PENDING_ERROR };
}

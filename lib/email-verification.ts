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

// The code is short-lived, so a lower cost than a password is enough; 12 would
// only make every attempt noticeably slower without changing the maths.
const OTP_BCRYPT_COST = 10;

export type IssueResult = {
  email: string;
  preview: boolean;
};

// Replaces any previous code, so only the newest email can succeed. The row is
// written before the email is attempted: if the provider fails, the cooldown
// and the resend button still have something to work from.
export async function issueVerificationCode(userId: string): Promise<IssueResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  if (!user) {
    throw new Error("This account no longer exists.");
  }

  const code = generateOtp();
  const codeHash = await bcrypt.hash(code, OTP_BCRYPT_COST);
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

  await prisma.emailVerification.upsert({
    where: { userId },
    create: { userId, codeHash, expiresAt },
    update: { codeHash, expiresAt, attempts: 0, createdAt: new Date() },
  });

  const result = await sendEmail({
    to: user.email,
    subject: "Your Event Ticketing code",
    text: `Your Event Ticketing code is ${code}. It expires in ${OTP_TTL_MINUTES} minutes.`,
  });

  // Only the preview path keeps the code readable, and only so the development
  // panel can show it. A real send leaves this null.
  await prisma.emailVerification.update({
    where: { userId },
    data: { previewCode: result.preview ? code : null },
  });

  return { email: user.email, preview: result.preview };
}

export async function resendWaitSeconds(userId: string) {
  const record = await prisma.emailVerification.findUnique({
    where: { userId },
    select: { createdAt: true },
  });
  return record ? secondsUntilResend(record.createdAt, OTP_RESEND_SECONDS) : 0;
}

export type VerifyResult = { ok: true } | { ok: false; error: string };

export async function verifyEmailCode(
  userId: string,
  code: string,
): Promise<VerifyResult> {
  const record = await prisma.emailVerification.findUnique({
    where: { userId },
  });

  if (!record) {
    return { ok: false, error: "No code is waiting. Ask for a new one." };
  }
  if (isOtpExpired(record.expiresAt)) {
    return { ok: false, error: "That code has expired. Ask for a new one." };
  }
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    return { ok: false, error: "Too many attempts. Ask for a new one." };
  }

  const matches = await bcrypt.compare(code, record.codeHash);
  if (!matches) {
    // Increment atomically and only while the row is under the limit. Reading
    // the old count and writing it back lets parallel guesses overwrite each
    // other and makes the five-attempt cap unreliable.
    const updated = await prisma.emailVerification.updateMany({
      where: { userId, attempts: { lt: OTP_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (updated.count === 0) {
      return { ok: false, error: "Too many attempts. Ask for a new one." };
    }
    const current = await prisma.emailVerification.findUnique({
      where: { userId },
      select: { attempts: true },
    });
    const left = Math.max(0, OTP_MAX_ATTEMPTS - (current?.attempts ?? 0));
    return {
      ok: false,
      error:
        left > 0
          ? `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.`
          : "Too many attempts. Ask for a new code.",
    };
  }

  // Claimed with a conditional delete rather than read-then-delete: two correct
  // submissions arriving together both compare true, but only one delete still
  // matches the stored hash. The loser gets an answer instead of a Prisma P2025,
  // and a newer code is never deleted by a request holding the older one.
  const claimed = await prisma.emailVerification.deleteMany({
    where: { userId, codeHash: record.codeHash },
  });
  if (claimed.count === 0) {
    const account = await prisma.user.findUnique({
      where: { id: userId },
      select: { emailVerifiedAt: true },
    });
    // If the address is already confirmed, another request spent this code and
    // the caller got what they asked for. Anything else means a newer code
    // replaced this one.
    return account?.emailVerifiedAt
      ? { ok: true }
      : { ok: false, error: "That code is not right. Ask for a new one." };
  }

  await prisma.user.update({
    where: { id: userId },
    data: { emailVerifiedAt: new Date() },
  });

  return { ok: true };
}

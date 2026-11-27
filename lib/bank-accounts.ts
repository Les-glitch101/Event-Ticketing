import bcrypt from "bcryptjs";

import { lastFour } from "@/lib/bank-rules";
import { sendEmail } from "@/lib/email";
import { RuleError } from "@/lib/events";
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

export type BankDetailsInput = {
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  branchCode: string;
};

export type SavedBankAccount = {
  bankName: string;
  accountHolder: string;
  accountLast4: string;
  branchCode: string;
};

// One account per user: the one an attendee pays from, or the one an
// organiser's payouts would go to. The role decides which, and a role change
// does not need a second row.
export function savedBankAccount(
  userId: string,
): Promise<SavedBankAccount | null> {
  return prisma.bankAccount.findUnique({
    where: { userId },
    select: {
      bankName: true,
      accountHolder: true,
      accountLast4: true,
      branchCode: true,
    },
  });
}

// The code goes to the account email, never to anything typed into the bank
// fields: the point is to prove the person asking controls the account. Only
// the last four digits of the number are kept, here and after confirmation.
export async function requestBankDetails(
  userId: string,
  details: BankDetailsInput,
): Promise<{ preview: boolean }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  if (!user) {
    throw new Error("This account no longer exists.");
  }

  const accountLast4 = lastFour(details.accountNumber);
  const code = generateOtp();
  const codeHash = await bcrypt.hash(code, CODE_COST);
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

  // The code is sent before the row is written, so a failed send leaves nothing
  // behind and one write records both the new code and the development preview.
  const result = await sendEmail({
    to: user.email,
    subject: "Confirm the banking details on your Event Ticketing account",
    text:
      `Your Event Ticketing code is ${code}. Enter it to save the ` +
      `${details.bankName} account ending ${accountLast4}. ` +
      `It expires in ${OTP_TTL_MINUTES} minutes.`,
  });

  // Only the development preview path keeps the code readable, so the profile
  // page can show it when no email provider is configured.
  const previewCode = result.preview ? code : null;

  await prisma.bankAccountVerification.upsert({
    where: { userId },
    create: {
      userId,
      bankName: details.bankName,
      accountHolder: details.accountHolder,
      accountLast4,
      branchCode: details.branchCode,
      codeHash,
      expiresAt,
      previewCode,
    },
    update: {
      bankName: details.bankName,
      accountHolder: details.accountHolder,
      accountLast4,
      branchCode: details.branchCode,
      codeHash,
      expiresAt,
      attempts: 0,
      createdAt: new Date(),
      previewCode,
    },
  });

  return { preview: result.preview };
}

export type PendingBankDetails = {
  bankName: string;
  accountHolder: string;
  accountLast4: string;
  branchCode: string;
  previewCode: string | null;
};

// An expired code can never be entered successfully, so the row is dropped here
// rather than left as a form that can only fail.
export async function pendingBankDetails(
  userId: string,
): Promise<{ pending: PendingBankDetails | null; expiredDropped: boolean }> {
  const record = await prisma.bankAccountVerification.findUnique({
    where: { userId },
    select: {
      bankName: true,
      accountHolder: true,
      accountLast4: true,
      branchCode: true,
      previewCode: true,
      expiresAt: true,
    },
  });
  if (!record) {
    return { pending: null, expiredDropped: false };
  }
  if (!isOtpExpired(record.expiresAt)) {
    const { bankName, accountHolder, accountLast4, branchCode, previewCode } =
      record;
    return {
      pending: {
        bankName,
        accountHolder,
        accountLast4,
        branchCode,
        previewCode,
      },
      expiredDropped: false,
    };
  }

  await prisma.bankAccountVerification.deleteMany({
    where: { userId, expiresAt: { lte: new Date() } },
  });
  return { pending: null, expiredDropped: true };
}

export async function bankDetailsWaitSeconds(userId: string) {
  const record = await prisma.bankAccountVerification.findUnique({
    where: { userId },
    select: { createdAt: true },
  });
  return record ? secondsUntilResend(record.createdAt, RESEND_SECONDS) : 0;
}

export async function cancelBankDetails(userId: string) {
  const removed = await prisma.bankAccountVerification.deleteMany({
    where: { userId },
  });
  return removed.count;
}

export type BankConfirmResult = { ok: true } | { ok: false; error: string };

const NO_PENDING_ERROR =
  "No banking details are waiting for confirmation. Enter them again.";

export async function confirmBankDetails(
  userId: string,
  code: string,
): Promise<BankConfirmResult> {
  const record = await prisma.bankAccountVerification.findUnique({
    where: { userId },
  });
  if (!record) {
    return { ok: false, error: NO_PENDING_ERROR };
  }
  if (isOtpExpired(record.expiresAt)) {
    return {
      ok: false,
      error: "That code has expired. Enter the banking details again.",
    };
  }
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    return {
      ok: false,
      error: "Too many attempts. Enter the banking details again.",
    };
  }

  const matches = await bcrypt.compare(code, record.codeHash);
  if (!matches) {
    // Increment atomically and only while under the cap, so two parallel guesses
    // cannot overwrite each other's count.
    await prisma.bankAccountVerification.updateMany({
      where: { userId, attempts: { lt: OTP_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    return { ok: false, error: "That code is not right." };
  }

  // Claim the row before writing the account, with the same conditional delete
  // the other one-time-code flows use, so two correct submissions cannot both
  // apply and the loser gets an answer rather than a Prisma P2025 error.
  const outcome = await prisma.$transaction(async (tx) => {
    const claimed = await tx.bankAccountVerification.deleteMany({
      where: { userId, codeHash: record.codeHash },
    });
    if (claimed.count === 0) {
      return false;
    }

    await tx.bankAccount.upsert({
      where: { userId },
      create: {
        userId,
        bankName: record.bankName,
        accountHolder: record.accountHolder,
        accountLast4: record.accountLast4,
        branchCode: record.branchCode,
      },
      update: {
        bankName: record.bankName,
        accountHolder: record.accountHolder,
        accountLast4: record.accountLast4,
        branchCode: record.branchCode,
      },
    });
    return true;
  });

  return outcome ? { ok: true } : { ok: false, error: NO_PENDING_ERROR };
}

// A code that never arrived can be replaced without retyping the account: the
// pending row keeps the details, and only the code and its clock change.
export async function resendBankCode(userId: string) {
  const record = await prisma.bankAccountVerification.findUnique({
    where: { userId },
  });
  if (!record) {
    throw new RuleError(NO_PENDING_ERROR);
  }

  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  if (!account) {
    throw new Error("This account no longer exists.");
  }

  const code = generateOtp();
  const codeHash = await bcrypt.hash(code, CODE_COST);
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

  const result = await sendEmail({
    to: account.email,
    subject: "Confirm the banking details on your Event Ticketing account",
    text:
      `Your Event Ticketing code is ${code}. Enter it to save the ` +
      `${record.bankName} account ending ${record.accountLast4}. ` +
      `It expires in ${OTP_TTL_MINUTES} minutes.`,
  });

  // One write, like the first request: the new code and the preview code land
  // together, and a send that throws leaves the old code untouched.
  await prisma.bankAccountVerification.update({
    where: { userId },
    data: {
      codeHash,
      expiresAt,
      attempts: 0,
      createdAt: new Date(),
      previewCode: result.preview ? code : null,
    },
  });

  return { preview: result.preview };
}

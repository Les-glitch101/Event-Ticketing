import { lastFour } from "@/lib/bank-rules";
import {
  confirmCode,
  pendingCode,
  prismaCodeTable,
  requestCode,
  resendCode,
  secondsUntilNextCode,
  type CodeMessages,
  type CodeRecord,
} from "@/lib/pending-code";
import { RuleError } from "@/lib/events";
import { OTP_TTL_MINUTES } from "@/lib/otp";
import { prisma } from "@/lib/prisma";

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

type BankPayload = SavedBankAccount;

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

// The pending row is what the shared code flow works on; only the last four
// digits are ever stored, here and after confirmation.
const table = prismaCodeTable<BankPayload>(prisma.bankAccountVerification, {
  bankName: true,
  accountHolder: true,
  accountLast4: true,
  branchCode: true,
});

const SUBJECT = "Confirm the banking details on your Event Ticketing account";
const NO_PENDING_ERROR =
  "No banking details are waiting for confirmation. Enter them again.";

const MESSAGES: CodeMessages = {
  missing: NO_PENDING_ERROR,
  expired: "That code has expired. Enter the banking details again.",
  tooMany: "Too many attempts. Enter the banking details again.",
  wrong: "That code is not right.",
};

// The code goes to the account email, never to anything typed into the bank
// fields: the point is to prove the person asking controls the account.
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

  const payload: BankPayload = {
    bankName: details.bankName,
    accountHolder: details.accountHolder,
    accountLast4: lastFour(details.accountNumber),
    branchCode: details.branchCode,
  };

  return requestCode({
    userId,
    email: user.email,
    subject: SUBJECT,
    text: (code, account) =>
      `Your Event Ticketing code is ${code}. Enter it to save the ` +
      `${account.bankName} account ending ${account.accountLast4}. ` +
      `It expires in ${OTP_TTL_MINUTES} minutes.`,
    payload,
    table,
  });
}

export type PendingBankDetails = {
  bankName: string;
  accountHolder: string;
  accountLast4: string;
  branchCode: string;
  previewCode: string | null;
};

export async function pendingBankDetails(
  userId: string,
): Promise<{ pending: PendingBankDetails | null; expiredDropped: boolean }> {
  const { pending, expiredDropped } = await pendingCode({ userId, table });
  if (!pending) {
    return { pending: null, expiredDropped };
  }

  const { bankName, accountHolder, accountLast4, branchCode, previewCode } =
    pending;
  return {
    pending: { bankName, accountHolder, accountLast4, branchCode, previewCode },
    expiredDropped: false,
  };
}

export async function bankDetailsWaitSeconds(userId: string) {
  const record = await table.read(userId);
  return record ? secondsUntilNextCode(record.createdAt) : 0;
}

export async function cancelBankDetails(userId: string) {
  return table.remove(userId);
}

export type BankConfirmResult = { ok: true } | { ok: false; error: string };

export function confirmBankDetails(
  userId: string,
  code: string,
): Promise<BankConfirmResult> {
  return confirmCode({
    userId,
    code,
    table,
    messages: MESSAGES,
    // Claim the row before writing the account, so two correct submissions
    // cannot both apply and the loser gets an answer rather than a P2025 error.
    apply: (id, record: CodeRecord & BankPayload) =>
      prisma.$transaction(async (tx) => {
        const claimed = await tx.bankAccountVerification.deleteMany({
          where: { userId: id, codeHash: record.codeHash },
        });
        if (claimed.count === 0) {
          return false;
        }

        const account = {
          bankName: record.bankName,
          accountHolder: record.accountHolder,
          accountLast4: record.accountLast4,
          branchCode: record.branchCode,
        };
        await tx.bankAccount.upsert({
          where: { userId: id },
          create: { userId: id, ...account },
          update: account,
        });
        return true;
      }),
  });
}

// A code that never arrived can be replaced without retyping the account: the
// pending row keeps the details, and only the code and its clock change.
export async function resendBankCode(userId: string) {
  const record = await table.read(userId);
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

  return resendCode({
    userId,
    email: account.email,
    subject: SUBJECT,
    text: (code, pending) =>
      `Your Event Ticketing code is ${code}. Enter it to save the ` +
      `${pending.bankName} account ending ${pending.accountLast4}. ` +
      `It expires in ${OTP_TTL_MINUTES} minutes.`,
    record,
    table,
  });
}

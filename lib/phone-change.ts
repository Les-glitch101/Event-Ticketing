import {
  confirmCode,
  pendingCode,
  prismaCodeTable,
  requestCode,
  secondsUntilNextCode,
  type CodeMessages,
  type CodeRecord,
} from "@/lib/pending-code";
import { OTP_TTL_MINUTES } from "@/lib/otp";
import { prisma } from "@/lib/prisma";

export type PhoneChangeIssueResult = { preview: boolean };

type PhonePayload = { phone: string };

// The code goes to the address already on the account, never to the number being
// added: the point is to prove the person asking is the account holder. The
// pending number is stored on its own so a confirmed code cannot be replayed
// against a different number.
const table = prismaCodeTable<PhonePayload>(prisma.phoneChange, {
  phone: true,
});

const SUBJECT = "Confirm the new cell number on your Event Ticketing account";
const NO_PENDING_ERROR =
  "No number is waiting for confirmation. Enter the new number again.";

const MESSAGES: CodeMessages = {
  missing: NO_PENDING_ERROR,
  expired: "That code has expired. Enter the new number again.",
  tooMany: "Too many attempts. Enter the new number again.",
  wrong: "That code is not right.",
};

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

  return requestCode({
    userId,
    email: user.email,
    subject: SUBJECT,
    text: (code, pending) =>
      `Your Event Ticketing code is ${code}. Enter it to change the cell number on your account to ${pending.phone}. It expires in ${OTP_TTL_MINUTES} minutes.`,
    payload: { phone },
    table,
  });
}

export type PendingPhoneChange = {
  phone: string;
  previewCode: string | null;
};

export async function pendingPhoneChange(
  userId: string,
): Promise<{ pending: PendingPhoneChange | null; expiredDropped: boolean }> {
  const { pending, expiredDropped } = await pendingCode({ userId, table });
  if (!pending) {
    return { pending: null, expiredDropped };
  }

  return {
    pending: { phone: pending.phone, previewCode: pending.previewCode },
    expiredDropped: false,
  };
}

export async function phoneChangeWaitSeconds(userId: string) {
  const record = await table.read(userId);
  return record ? secondsUntilNextCode(record.createdAt) : 0;
}

// A mistyped number, or a code the person never received, should not leave the
// profile stuck on a code form. A cancel clears the pending row and the page
// falls back to the number form.
export async function cancelPhoneChange(userId: string) {
  return table.remove(userId);
}

export type PhoneChangeResult = { ok: true } | { ok: false; error: string };

export function verifyPhoneChange(
  userId: string,
  code: string,
): Promise<PhoneChangeResult> {
  return confirmCode({
    userId,
    code,
    table,
    messages: MESSAGES,
    // Claim the row before writing the number. When another request won the
    // claim, the answer is success only if the account already holds the number
    // this code was confirming.
    apply: (id, record: CodeRecord & PhonePayload) =>
      prisma.$transaction(async (tx) => {
        const claimed = await tx.phoneChange.deleteMany({
          where: { userId: id, codeHash: record.codeHash },
        });
        if (claimed.count === 0) {
          const account = await tx.user.findUnique({
            where: { id },
            select: { phone: true },
          });
          return account?.phone === record.phone;
        }

        await tx.user.update({
          where: { id },
          data: { phone: record.phone },
        });
        return true;
      }),
  });
}

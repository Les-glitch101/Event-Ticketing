import bcrypt from "bcryptjs";

import { isAdmin } from "@/lib/admin";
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
import type { SessionUser } from "@/lib/session";

const OTP_BCRYPT_COST = 10;

// A phone photo is large, but the data URL lives in SQLite with the account, so
// the limit is deliberately modest. The form's accept attribute is a hint; the
// server checks the type and size again.
export const STUDENT_CARD_MAX_BYTES = 4 * 1024 * 1024;
export const STUDENT_CARD_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type StudentCardType = (typeof STUDENT_CARD_TYPES)[number];

// Browsers report a MIME type, but the bytes are what determine whether the
// file really is an image. The three accepted formats each have a short, fixed
// signature at the start of the file.
function ascii(bytes: Uint8Array, start: number, end: number) {
  return String.fromCharCode(...bytes.slice(start, end));
}

export function detectStudentCardType(
  bytes: Uint8Array,
): StudentCardType | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    ascii(bytes, 0, 4) === "RIFF" &&
    ascii(bytes, 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export const STUDENT_QUEUE_PAGE_SIZE = 10;
const MAX_REJECTION_REASON = 500;

export const STUDENT_STATUS = {
  unverified: "unverified",
  emailPending: "email_pending",
  pending: "pending",
  verified: "verified",
  rejected: "rejected",
} as const;

export type StudentVerificationStatus =
  (typeof STUDENT_STATUS)[keyof typeof STUDENT_STATUS];

export const STUDENT_STATUS_LABEL: Record<
  StudentVerificationStatus,
  string
> = {
  unverified: "Not submitted",
  email_pending: "Confirm student email",
  pending: "Waiting for approval",
  verified: "Verified",
  rejected: "Not approved",
};

export const STUDENT_STATUS_CLASS: Record<
  StudentVerificationStatus,
  string
> = {
  unverified: "tag",
  email_pending: "badge badge-draft",
  pending: "badge badge-draft",
  verified: "badge badge-open",
  rejected: "badge badge-cancelled",
};

export function studentStatusLabel(status: string | null | undefined) {
  return (
    STUDENT_STATUS_LABEL[status as StudentVerificationStatus] ??
    STUDENT_STATUS_LABEL.unverified
  );
}

// A single sentence the booking and checkout paths can use, so the same state
// cannot get two different explanations.
export function studentVerificationRefusal(
  status: string | null | undefined,
): string | null {
  switch (status) {
    case STUDENT_STATUS.verified:
      return null;
    case STUDENT_STATUS.emailPending:
      return "Confirm the code sent to your student email before reserving a Student ticket. Enter it in Profile.";
    case STUDENT_STATUS.pending:
      return "Your student card and email are waiting for admin approval. You can book a Standard ticket until they are approved.";
    case STUDENT_STATUS.rejected:
      return "Your student verification was not approved. Submit a new student card photo and student email in Profile, then confirm the code.";
    default:
      return "Student tickets need a student card and a confirmed student email. Complete verification in Profile first.";
  }
}

export async function getStudentVerification(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      studentEmail: true,
      studentVerificationStatus: true,
      studentSubmittedAt: true,
      studentEmailVerifiedAt: true,
      studentVerifiedAt: true,
    },
  });
}

async function issueStudentEmailCode(userId: string, email: string) {
  const code = generateOtp();
  const codeHash = await bcrypt.hash(code, OTP_BCRYPT_COST);
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);
  const createdAt = new Date();

  await prisma.studentEmailVerification.upsert({
    where: { userId },
    create: { userId, email, codeHash, expiresAt, createdAt },
    update: {
      email,
      codeHash,
      expiresAt,
      attempts: 0,
      createdAt,
      previewCode: null,
    },
  });

  const result = await sendEmail({
    to: email,
    subject: "Confirm your student email for Event Ticketing",
    text: `Your Event Ticketing student verification code is ${code}. It expires in ${OTP_TTL_MINUTES} minutes.`,
  });

  // Only the preview path keeps the code readable, and only so the profile page
  // can show it in development. A real send leaves this null.
  await prisma.studentEmailVerification.update({
    where: { userId },
    data: { previewCode: result.preview ? code : null },
  });

  return { email, preview: result.preview };
}

export async function submitStudentCardAndEmail(
  user: SessionUser,
  input: { studentEmail: string; cardImage: string },
) {
  if (user.role !== "attendee") {
    throw new RuleError("Only attendees need student verification.");
  }

  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { studentVerificationStatus: true },
  });
  if (!account) {
    throw new RuleError("That account no longer exists.");
  }
  if (account.studentVerificationStatus === STUDENT_STATUS.verified) {
    throw new RuleError("Your student verification is already approved.");
  }

  const linked = await prisma.user.findFirst({
    where: {
      studentEmail: input.studentEmail,
      id: { not: user.id },
    },
    select: { id: true },
  });
  if (linked) {
    throw new RuleError(
      "That student email is already linked to another account.",
    );
  }

  const now = new Date();
  try {
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          studentEmail: input.studentEmail,
          studentCardImage: input.cardImage,
          studentVerificationStatus: STUDENT_STATUS.emailPending,
          studentSubmittedAt: now,
          studentEmailVerifiedAt: null,
          studentVerifiedAt: null,
          studentRejectionReason: null,
          studentReviewedById: null,
          studentReviewedAt: null,
        },
      }),
      prisma.studentEmailVerification.deleteMany({ where: { userId: user.id } }),
    ]);
  } catch (error) {
    // The friendly check above can still lose a race, so the unique index is
    // the real guarantee and this turns that conflict into the same message.
    if ((error as { code?: string }).code === "P2002") {
      throw new RuleError(
        "That student email is already linked to another account.",
      );
    }
    throw error;
  }

  try {
    return await issueStudentEmailCode(user.id, input.studentEmail);
  } catch {
    throw new RuleError(
      "The student email could not be sent. Check the address and try again.",
    );
  }
}

export async function resendStudentEmailCode(user: SessionUser) {
  if (user.role !== "attendee") {
    throw new RuleError("Only attendees need student verification.");
  }

  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      studentEmail: true,
      studentCardImage: true,
      studentVerificationStatus: true,
    },
  });
  if (
    !account ||
    account.studentVerificationStatus !== STUDENT_STATUS.emailPending ||
    !account.studentEmail ||
    !account.studentCardImage
  ) {
    throw new RuleError("Submit your student card and student email first.");
  }

  const wait = await studentEmailResendWaitSeconds(user.id);
  if (wait > 0) {
    throw new RuleError(
      `Wait ${wait} seconds before asking for another code.`,
    );
  }

  try {
    return await issueStudentEmailCode(user.id, account.studentEmail);
  } catch {
    throw new RuleError(
      "The student email could not be sent. Try again in a moment.",
    );
  }
}

export async function studentEmailResendWaitSeconds(userId: string) {
  const record = await prisma.studentEmailVerification.findUnique({
    where: { userId },
    select: { createdAt: true },
  });
  return record
    ? secondsUntilResend(record.createdAt, OTP_RESEND_SECONDS)
    : 0;
}

export type StudentEmailVerifyResult =
  | { ok: true }
  | { ok: false; error: string };

export async function verifyStudentEmailCode(
  userId: string,
  code: string,
): Promise<StudentEmailVerifyResult> {
  const record = await prisma.studentEmailVerification.findUnique({
    where: { userId },
  });
  if (!record) {
    return { ok: false, error: "No code is waiting. Submit your details again." };
  }
  if (isOtpExpired(record.expiresAt)) {
    return { ok: false, error: "That code has expired. Ask for a new one." };
  }
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    return { ok: false, error: "Too many attempts. Ask for a new code." };
  }

  const matches = await bcrypt.compare(code, record.codeHash);
  if (!matches) {
    // Increment atomically and only while the row is under the limit. Parallel
    // guesses therefore cannot all overwrite the same old attempt count.
    const updated = await prisma.studentEmailVerification.updateMany({
      where: { userId, attempts: { lt: OTP_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (updated.count === 0) {
      return { ok: false, error: "Too many attempts. Ask for a new code." };
    }
    const current = await prisma.studentEmailVerification.findUnique({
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

  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      studentEmail: true,
      studentCardImage: true,
      studentVerificationStatus: true,
    },
  });
  if (
    !account ||
    account.studentVerificationStatus !== STUDENT_STATUS.emailPending ||
    !account.studentEmail ||
    !account.studentCardImage
  ) {
    return {
      ok: false,
      error: "Your submission is no longer waiting for a code. Submit it again.",
    };
  }
  if (record.email !== account.studentEmail) {
    return {
      ok: false,
      error: "The student email changed. Submit the new one again.",
    };
  }

  // The same conditional claim as the account code, so a parallel correct
  // submission cannot spend the code twice and the loser gets an answer rather
  // than a Prisma P2025.
  const claimed = await prisma.studentEmailVerification.deleteMany({
    where: { userId, codeHash: record.codeHash },
  });
  if (claimed.count === 0) {
    const fresh = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        studentVerificationStatus: true,
        studentEmailVerifiedAt: true,
      },
    });
    // The confirmed timestamp is set only when a code is accepted and is cleared
    // by a new submission, so it alone says whether the request that won the
    // race did what this caller asked for.
    return fresh?.studentEmailVerifiedAt
      ? { ok: true }
      : {
          ok: false,
          error:
            "Your submission is no longer waiting for a code. Submit it again.",
        };
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      studentVerificationStatus: STUDENT_STATUS.pending,
      studentEmailVerifiedAt: new Date(),
    },
  });

  return { ok: true };
}

// A deactivated account cannot sign in, so it cannot book even if it were
// approved. Leaving it in the queue would ask an admin to review someone who is
// no longer a user, and would inflate the count.
function pendingStudentWhere() {
  return {
    role: "attendee",
    isActive: true,
    studentVerificationStatus: STUDENT_STATUS.pending,
    studentEmail: { not: null },
    studentCardImage: { not: null },
    studentEmailVerifiedAt: { not: null },
  };
}

export async function listPendingStudentVerifications(
  reviewer: SessionUser,
  page = 0,
) {
  if (!isAdmin(reviewer)) {
    throw new RuleError("Only an admin can review students.");
  }

  const pageIndex = Number.isInteger(page) && page >= 0 ? page : 0;
  return prisma.user.findMany({
    where: pendingStudentWhere(),
    orderBy: [{ studentSubmittedAt: "asc" }, { name: "asc" }],
    skip: pageIndex * STUDENT_QUEUE_PAGE_SIZE,
    take: STUDENT_QUEUE_PAGE_SIZE,
    select: {
      id: true,
      name: true,
      email: true,
      studentEmail: true,
      studentCardImage: true,
      studentSubmittedAt: true,
      studentEmailVerifiedAt: true,
    },
  });
}

export async function countPendingStudentVerifications(reviewer: SessionUser) {
  if (!isAdmin(reviewer)) {
    throw new RuleError("Only an admin can review students.");
  }
  return prisma.user.count({ where: pendingStudentWhere() });
}

export async function reviewStudentVerification(
  reviewer: SessionUser,
  attendeeId: string,
  decision: "approved" | "rejected",
  reason = "",
) {
  if (!isAdmin(reviewer)) {
    throw new RuleError("Only an admin can review students.");
  }
  if (decision !== "approved" && decision !== "rejected") {
    throw new RuleError("Choose whether to approve or reject this student.");
  }

  const rejectionReason = reason.trim();
  if (decision === "rejected") {
    if (rejectionReason.length < 3) {
      throw new RuleError("Give a short reason for rejecting this student.");
    }
    if (rejectionReason.length > MAX_REJECTION_REASON) {
      throw new RuleError(
        `Keep the reason under ${MAX_REJECTION_REASON} characters.`,
      );
    }
  }

  const attendee = await prisma.user.findUnique({
    where: { id: attendeeId },
    select: {
      role: true,
      studentEmail: true,
      studentCardImage: true,
      studentEmailVerifiedAt: true,
      studentVerificationStatus: true,
    },
  });
  if (!attendee || attendee.role !== "attendee") {
    throw new RuleError("That attendee does not exist.");
  }
  if (!attendee.studentEmail || !attendee.studentCardImage) {
    throw new RuleError(
      "That attendee has not submitted a student card and student email.",
    );
  }
  if (!attendee.studentEmailVerifiedAt) {
    throw new RuleError(
      "That attendee has not confirmed their student email yet.",
    );
  }

  const nextStatus =
    decision === "approved" ? STUDENT_STATUS.verified : STUDENT_STATUS.rejected;
  if (attendee.studentVerificationStatus === nextStatus) {
    return;
  }
  if (attendee.studentVerificationStatus !== STUDENT_STATUS.pending) {
    throw new RuleError("That student is no longer waiting for review.");
  }

  // Conditional on the row still being pending, so two admins reviewing at the
  // same moment cannot overwrite each other's decision.
  const changed = await prisma.user.updateMany({
    where: {
      id: attendeeId,
      studentVerificationStatus: STUDENT_STATUS.pending,
    },
    data: {
      studentVerificationStatus: nextStatus,
      studentVerifiedAt: decision === "approved" ? new Date() : null,
      studentRejectionReason:
        decision === "rejected" ? rejectionReason : null,
      studentReviewedById: reviewer.id,
      studentReviewedAt: new Date(),
      // The photo is evidence for one decision, not a record to keep. It is
      // deleted as the decision is written, in the same update, so a card is
      // never left behind after its review. A rejected attendee uploads a new
      // one when they resubmit.
      studentCardImage: null,
    },
  });
  if (changed.count === 0) {
    throw new RuleError("That student is no longer waiting for review.");
  }
}

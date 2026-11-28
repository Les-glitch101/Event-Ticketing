"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  cancelBankDetails,
  confirmBankDetails,
  pendingBankDetails,
  requestBankDetails,
  resendBankCode,
  savedBankAccount,
} from "@/lib/bank-accounts";
import { RuleError } from "@/lib/events";
import {
  cancelPhoneChange,
  phoneChangeWaitSeconds,
  requestPhoneChange,
  verifyPhoneChange,
} from "@/lib/phone-change";
import { OTP_RESEND_SECONDS } from "@/lib/otp-rules";
import { prisma } from "@/lib/prisma";
import type {
  ProfileState,
  StudentVerificationState,
} from "@/lib/profile-types";
import { takeRateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import {
  detectStudentCardType,
  resendStudentEmailCode,
  STUDENT_CARD_MAX_BYTES,
  STUDENT_CARD_TYPES,
  submitStudentCardAndEmail,
  verifyStudentEmailCode,
} from "@/lib/student-verification";
import {
  bankDetailsSchema,
  fieldErrorsFrom,
  phoneSchema,
  studentEmailSchema,
} from "@/lib/validation";

const PHONE_CHANGE_LIMIT = 5;
const PHONE_CHANGE_WINDOW_MS = 15 * 60 * 1000;

// Contact details are only changed after a code sent to the account email is
// confirmed, so a stolen session cannot quietly redirect someone's contact
// information. The number is left alone until that code comes back.
export async function updatePhoneAction(
  _previous: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  const raw = String(formData.get("phone") ?? "");
  const parsed = phoneSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      fieldErrors: { phone: parsed.error.issues[0]?.message ?? "Enter a cell number." },
      fields: { phone: raw },
    };
  }

  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { phone: true },
  });
  if (account?.phone === parsed.data) {
    return { message: "That is already the number saved on your account." };
  }

  // Counted before the cooldown, like the reset form: repeated submissions are
  // capped even while the resend window is still open.
  const limit = takeRateLimit(
    `phone-change:${user.id}`,
    PHONE_CHANGE_LIMIT,
    PHONE_CHANGE_WINDOW_MS,
  );
  if (!limit.allowed) {
    const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
    return {
      error: `Too many code requests. Try again in about ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
      fields: { phone: raw },
    };
  }

  const wait = await phoneChangeWaitSeconds(user.id);
  if (wait > 0) {
    return {
      error: `Wait ${wait} seconds before asking for another code.`,
      fields: { phone: raw },
    };
  }

  try {
    const result = await requestPhoneChange(user.id, parsed.data);
    revalidatePath("/profile");
    revalidatePath("/profile/cell-number");
    return {
      message: result.preview
        ? "Email is not set up here, so the code was printed in the server terminal."
        : `A code is on its way to ${user.email} to confirm ${parsed.data}.`,
      fields: { phone: parsed.data },
    };
  } catch {
    return {
      error: "The code could not be sent. Check the number and try again.",
      fields: { phone: raw },
    };
  }
}

// The state parameter is unused because a successful confirmation navigates
// instead of returning; the signature is what useActionState requires on the
// client, and every failure path still returns a state.
export async function confirmPhoneChangeAction(
  _previous: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  const code = String(formData.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(code)) {
    return { fieldErrors: { code: "Enter the 6-digit code from the email." } };
  }

  const result = await verifyPhoneChange(user.id, code);
  if (!result.ok) {
    return { error: result.error };
  }

  // The code form disappears once the pending row is gone, so a message
  // returned to it would unmount unseen. The redirect carries the confirmation
  // to the page that renders after the change.
  revalidatePath("/profile");
  revalidatePath("/profile/cell-number");
  redirect("/profile/cell-number?phoneSaved=1");
}

// Clears the pending number so the person can correct a typo or start over.
// The number they had typed comes back with the redirect, so a small mistake can
// be fixed in place instead of typed again.
export async function cancelPhoneChangeAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  await cancelPhoneChange(user.id);
  revalidatePath("/profile");
  revalidatePath("/profile/cell-number");

  const draft = String(formData.get("phone") ?? "")
    .trim()
    .slice(0, 32);
  redirect(
    draft
      ? `/profile/cell-number?draft=${encodeURIComponent(draft)}`
      : "/profile/cell-number",
  );
}

const BANK_CHANGE_LIMIT = 5;
const BANK_CHANGE_WINDOW_MS = 15 * 60 * 1000;

// Banking details are saved only after a code sent to the account email is
// entered, for the same reason as a new cell number: a stolen session must
// not be able to point someone's money at another account.
export async function requestBankDetailsAction(
  _previous: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }
  if (user.role === "admin") {
    return {
      error: "Admin accounts do not pay for or receive ticket money.",
    };
  }

  const raw = {
    bankName: String(formData.get("bankName") ?? ""),
    accountHolder: String(formData.get("accountHolder") ?? ""),
    accountNumber: String(formData.get("accountNumber") ?? ""),
    branchCode: String(formData.get("branchCode") ?? ""),
  };
  const parsed = bankDetailsSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFrom(parsed.error.issues), fields: raw };
  }

  const limit = takeRateLimit(
    `bank-change:${user.id}`,
    BANK_CHANGE_LIMIT,
    BANK_CHANGE_WINDOW_MS,
  );
  if (!limit.allowed) {
    const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
    return {
      error: `Too many code requests. Try again in about ${minutes} ${
        minutes === 1 ? "minute" : "minutes"
      }.`,
      fields: raw,
    };
  }

  try {
    const result = await requestBankDetails(user.id, parsed.data);
    revalidatePath("/profile");
    revalidatePath("/profile/banking");
    return {
      message: result.preview
        ? "Email is not set up here, so the code was printed in the server terminal."
        : `A code is on its way to ${user.email} to confirm the ${parsed.data.bankName} account.`,
    };
  } catch {
    return {
      error: "The code could not be sent. Check the details and try again.",
      fields: raw,
    };
  }
}

export async function confirmBankDetailsAction(
  _previous: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  const code = String(formData.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(code)) {
    return { fieldErrors: { code: "Enter the 6-digit code from the email." } };
  }

  const result = await confirmBankDetails(user.id, code);
  if (!result.ok) {
    return { error: result.error };
  }

  revalidatePath("/profile");
  revalidatePath("/profile/banking");
  redirect("/profile/banking?bankSaved=1");
}

export async function resendBankCodeAction(
  _previous: ProfileState,
  _formData: FormData,
): Promise<ProfileState> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  try {
    const result = await resendBankCode(user.id);
    revalidatePath("/profile");
    revalidatePath("/profile/banking");
    return {
      message: result.preview
        ? "Email is not set up here, so the new code was printed in the server terminal."
        : "A new code is on its way. You can resend again in 90 seconds.",
    };
  } catch (error) {
    if (error instanceof RuleError) {
      return { error: error.message };
    }
    throw error;
  }
}

export async function cancelBankDetailsAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  await cancelBankDetails(user.id);
  revalidatePath("/profile");
  revalidatePath("/profile/banking");
  redirect("/profile/banking");
}

function readStudentCard(
  formData: FormData,
): { ok: true; file: File } | { ok: false; error: string } {
  const value = formData.get("studentCard");
  if (!(value instanceof File) || value.size === 0) {
    return { ok: false, error: "Take or choose a photo of your student card." };
  }
  if (
    !STUDENT_CARD_TYPES.includes(
      value.type as (typeof STUDENT_CARD_TYPES)[number],
    )
  ) {
    return {
      ok: false,
      error: "Use a JPG, PNG or WebP photo of your student card.",
    };
  }
  if (value.size > STUDENT_CARD_MAX_BYTES) {
    return { ok: false, error: "Keep the student card photo under 4 MB." };
  }
  return { ok: true, file: value };
}

export async function submitStudentVerificationAction(
  _previous: StudentVerificationState,
  formData: FormData,
): Promise<StudentVerificationState> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  const rawEmail = String(formData.get("studentEmail") ?? "");
  const parsedEmail = studentEmailSchema.safeParse(rawEmail);
  const card = readStudentCard(formData);
  const fieldErrors: Record<string, string> = {};

  if (!parsedEmail.success) {
    fieldErrors.studentEmail =
      parsedEmail.error.issues[0]?.message ?? "Enter your student email.";
  }
  if (!card.ok) {
    fieldErrors.studentCard = card.error;
  }
  if (Object.keys(fieldErrors).length > 0 || !parsedEmail.success || !card.ok) {
    return {
      fieldErrors,
      fields: { studentEmail: rawEmail },
    };
  }

  const bytes = Buffer.from(await card.file.arrayBuffer());
  const detected = detectStudentCardType(bytes);
  if (!detected || detected !== card.file.type) {
    return {
      fieldErrors: {
        studentCard: "That file is not a valid JPG, PNG or WebP image.",
      },
      fields: { studentEmail: rawEmail },
    };
  }
  const cardImage = `data:${detected};base64,${bytes.toString("base64")}`;

  try {
    const result = await submitStudentCardAndEmail(user, {
      studentEmail: parsedEmail.data,
      cardImage,
    });
    revalidatePath("/profile");
    revalidatePath("/profile/student");
    return {
      saved: true,
      message: result.preview
        ? "Email is not set up here, so the code was printed in the server terminal."
        : `A code is on its way to ${parsedEmail.data}.`,
      fields: { studentEmail: parsedEmail.data },
    };
  } catch (error) {
    revalidatePath("/profile");
    revalidatePath("/profile/student");
    if (error instanceof RuleError) {
      return { error: error.message, fields: { studentEmail: rawEmail } };
    }
    throw error;
  }
}

export async function confirmStudentEmailAction(
  _previous: StudentVerificationState,
  formData: FormData,
): Promise<StudentVerificationState> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  const code = String(formData.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(code)) {
    return { fieldErrors: { code: "Enter the 6-digit code from the email." } };
  }

  const result = await verifyStudentEmailCode(user.id, code);
  if (!result.ok) {
    return { error: result.error };
  }

  revalidatePath("/profile");
  revalidatePath("/profile/student");
  return { saved: true };
}

export async function resendStudentEmailCodeAction(
  _previous: StudentVerificationState,
  _formData: FormData,
): Promise<StudentVerificationState> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  try {
    const result = await resendStudentEmailCode(user);
    revalidatePath("/profile");
    revalidatePath("/profile/student");
    return {
      message: result.preview
        ? "Email is not set up here, so the new code was printed in the server terminal."
        : "A new code is on its way. You can resend again in 90 seconds.",
    };
  } catch (error) {
    if (error instanceof RuleError) {
      return { error: error.message };
    }
    throw error;
  }
}

"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";

import { issueVerificationCode } from "@/lib/phone-verification";
import { prisma } from "@/lib/prisma";
import type { ProfileState } from "@/lib/profile-types";
import { getCurrentUser } from "@/lib/session";
import { passwordSchema, phoneSchema } from "@/lib/validation";

const BCRYPT_COST = 12;

// A new number is unverified by definition, and any code already sent to the
// old number is deleted before a new one goes out, so the old SMS cannot be
// used to confirm the new number.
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

  const phone = parsed.data;

  await prisma.user.update({
    where: { id: user.id },
    data: { phone, phoneVerifiedAt: null },
  });
  await prisma.phoneVerification.deleteMany({ where: { userId: user.id } });

  let sent = true;
  try {
    await issueVerificationCode(user.id);
  } catch {
    sent = false;
  }

  redirect(sent ? "/verify-phone" : "/verify-phone?send=failed");
}

export async function changePasswordAction(
  _previous: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  const current = String(formData.get("currentPassword") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  const parsed = passwordSchema.safeParse(next);
  const fieldErrors: Record<string, string> = {};
  if (!current) {
    fieldErrors.currentPassword = "Enter your current password.";
  }
  if (!parsed.success) {
    fieldErrors.newPassword = parsed.error.issues[0]?.message ?? "Choose a new password.";
  }
  if (next !== confirm) {
    fieldErrors.confirmPassword = "The two new passwords do not match.";
  }
  if (Object.keys(fieldErrors).length > 0 || !parsed.success) {
    return { fieldErrors };
  }

  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { passwordHash: true },
  });
  if (!account) {
    redirect("/signin");
  }

  const matches = await bcrypt.compare(current, account.passwordHash);
  if (!matches) {
    return {
      fieldErrors: { currentPassword: "That is not your current password." },
    };
  }

  const passwordHash = await bcrypt.hash(parsed.data, BCRYPT_COST);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash },
  });

  return { message: "Password changed. Use the new one next time you sign in." };
}

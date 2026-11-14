"use server";

import { redirect } from "next/navigation";

import { issueVerificationCode } from "@/lib/phone-verification";
import { prisma } from "@/lib/prisma";
import type { ProfileState } from "@/lib/profile-types";
import { getCurrentUser } from "@/lib/session";
import { phoneSchema } from "@/lib/validation";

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

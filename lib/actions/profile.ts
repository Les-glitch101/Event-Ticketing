"use server";

import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import type { ProfileState } from "@/lib/profile-types";
import { getCurrentUser } from "@/lib/session";
import { phoneSchema } from "@/lib/validation";

// The cell number is contact information only; identity is confirmed by email,
// so changing the number does not start a verification flow.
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

  await prisma.user.update({
    where: { id: user.id },
    data: { phone: parsed.data },
  });

  redirect("/profile");
}

"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";

import type { ResetState } from "@/lib/password-reset-types";
import {
  applyNewPassword,
  issueResetCode,
  resetWaitSeconds,
  verifyResetCode,
} from "@/lib/password-reset";
import { prisma } from "@/lib/prisma";
import { takeRateLimit } from "@/lib/rate-limit";
import { passwordSchema, signInSchema } from "@/lib/validation";

const BCRYPT_COST = 12;

// Always ends on the same page for a valid address, whether or not an account
// exists, so the form cannot be used to discover registered addresses.
export async function requestResetAction(
  _previous: ResetState,
  formData: FormData,
): Promise<ResetState> {
  const raw = {
    email: String(formData.get("email") ?? ""),
  };

  const parsed = signInSchema.pick({ email: true }).safeParse(raw);
  if (!parsed.success) {
    return {
      fieldErrors: {
        email: parsed.error.issues[0]?.message ?? "Enter your email address.",
      },
      fields: raw,
    };
  }

  // Per-address throttle before the account lookup. It applies whether or not
  // the address exists, so a flood of reset requests cannot be used to send
  // unlimited mail or to probe for registered accounts.
  const limit = takeRateLimit(
    `password-reset:${parsed.data.email}`,
    5,
    15 * 60 * 1000,
  );

  if (limit.allowed) {
    const user = await prisma.user.findUnique({
      where: { email: parsed.data.email },
      select: { id: true },
    });

    if (user) {
      const wait = await resetWaitSeconds(user.id);
      if (wait === 0) {
        try {
          await issueResetCode(user.id);
        } catch {
          // A failed email is not reported: doing so would confirm the account.
        }
      }
    }
  }

  redirect(`/reset-password?email=${encodeURIComponent(parsed.data.email)}`);
}

export async function resetPasswordAction(
  _previous: ResetState,
  formData: FormData,
): Promise<ResetState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const code = String(formData.get("code") ?? "").trim();
  const next = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  const parsed = passwordSchema.safeParse(next);
  const fieldErrors: Record<string, string> = {};
  if (!/^\d{6}$/.test(code)) {
    fieldErrors.code = "Enter the 6-digit code from the email.";
  }
  if (!parsed.success) {
    fieldErrors.password = parsed.error.issues[0]?.message ?? "Choose a new password.";
  }
  if (next !== confirm) {
    fieldErrors.confirm = "The two passwords do not match.";
  }
  if (Object.keys(fieldErrors).length > 0 || !parsed.success) {
    return { fieldErrors, fields: { email } };
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (!user) {
    return { error: "That code is not right, or it has expired." };
  }

  // Hash first: bcrypt is the slow step, and doing it before the code is spent
  // means a failure there leaves the code usable rather than burning it.
  const passwordHash = await bcrypt.hash(parsed.data, BCRYPT_COST);

  // verifyResetCode spends the code as it checks it, so a code cannot be used
  // twice and the password no longer needs a second delete that could race.
  const verified = await verifyResetCode(user.id, code);
  if (!verified.ok) {
    return { error: verified.error };
  }

  // The new password and the bumped session version are written together, so
  // any signed-in device holding the old password's cookie is signed out.
  await applyNewPassword(user.id, passwordHash);

  redirect("/signin?reset=1");
}

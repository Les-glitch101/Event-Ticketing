"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { OTP_RESEND_SECONDS } from "@/lib/otp-rules";
import {
  issueVerificationCode,
  resendWaitSeconds,
  verifyPhoneCode,
} from "@/lib/phone-verification";
import type { PhoneState } from "@/lib/phone-types";
import { getCurrentUser } from "@/lib/session";

export async function verifyPhoneAction(
  _previous: PhoneState,
  formData: FormData,
): Promise<PhoneState> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  const code = String(formData.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(code)) {
    return { fieldError: "Enter the 6-digit code from the SMS." };
  }

  const result = await verifyPhoneCode(user.id, code);
  if (!result.ok) {
    return { error: result.error };
  }

  redirect("/");
}

export async function resendPhoneCodeAction(
  _previous: PhoneState,
  _formData: FormData,
): Promise<PhoneState> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  // Checked here as well as in the button, because the button is only a hint;
  // the request itself is what must be throttled.
  const wait = await resendWaitSeconds(user.id);
  if (wait > 0) {
    return {
      error: `Wait ${wait} seconds before asking for another code.`,
    };
  }

  try {
    const { preview } = await issueVerificationCode(user.id);
    // A new code replaces the old one, and the development panel is rendered
    // by the page, so it needs a fresh render to show it.
    revalidatePath("/verify-phone");
    return {
      message: preview
        ? "SMS is not set up here, so the new code was printed in the server terminal."
        : `A new code is on its way. You can resend again in ${OTP_RESEND_SECONDS} seconds.`,
    };
  } catch {
    return { error: "We could not send the SMS. Check the number and try again." };
  }
}

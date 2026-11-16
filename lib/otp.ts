import { randomInt } from "node:crypto";

import { OTP_LENGTH } from "@/lib/otp-rules";

export {
  OTP_LENGTH,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_SECONDS,
  OTP_TTL_MINUTES,
} from "@/lib/otp-rules";

// randomInt is drawn from the CSPRNG, unlike Math.random, so one code cannot be
// predicted from another. The padding matters: 42 becomes "000042".
export function generateOtp() {
  const ceiling = 10 ** OTP_LENGTH;
  return randomInt(0, ceiling).toString().padStart(OTP_LENGTH, "0");
}

export function isOtpExpired(expiresAt: Date, now = new Date()) {
  return expiresAt.getTime() <= now.getTime();
}

// Shows enough of the address to recognise it without printing the whole thing
// into the page: leslesiamo@gmail.com becomes l•••••••••@gmail.com.
export function maskEmail(email: string) {
  const at = email.lastIndexOf("@");
  if (at <= 0) {
    return email;
  }
  const name = email.slice(0, at);
  const domain = email.slice(at);
  return `${name.slice(0, 1)}${"•".repeat(Math.max(3, name.length - 1))}${domain}`;
}

// Whole seconds left on the resend cooldown, never negative.
export function secondsUntilResend(createdAt: Date, waitSeconds: number, now = new Date()) {
  const elapsed = Math.floor((now.getTime() - createdAt.getTime()) / 1000);
  return Math.max(0, Math.min(waitSeconds, waitSeconds - elapsed));
}

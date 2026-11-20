"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";

import type { AuthState } from "@/lib/auth-types";
import { issueVerificationCode } from "@/lib/email-verification";
import { prisma } from "@/lib/prisma";
import { releaseRateLimit, takeRateLimit } from "@/lib/rate-limit";
import { clearSessionCookie, setSessionCookie } from "@/lib/session";
import {
  fieldErrorsFrom,
  registerSchema,
  signInSchema,
} from "@/lib/validation";

const BCRYPT_COST = 12;
const SIGN_IN_LIMIT = 10;
const SIGN_IN_WINDOW_MINUTES = 15;

// A valid hash of a value nobody knows. Comparing against this when the email
// does not exist keeps the failed sign-in time close to a real wrong password,
// so response timing does not reveal which addresses have accounts.
const DUMMY_PASSWORD_HASH =
  "$2b$12$cjkrBwMFYv/ehBScNskz5.UEUfXLyPHJQZdQtIAP.RZD9zEqp71oS";

// BR-14: a failed sign-in never says which field was wrong, so the form cannot
// be used to find out which email addresses have accounts.
const GENERIC_SIGN_IN_ERROR = "Email or password is incorrect.";

export async function registerAction(
  _previous: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const raw = {
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    password: String(formData.get("password") ?? ""),
  };

  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
      fields: { name: raw.name, email: raw.email, phone: raw.phone },
    };
  }

  const { name, email, phone, password } = parsed.data;
  const taken = { name, email, phone };

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existing) {
    return {
      error: "An account with that email already exists. Sign in instead.",
      fields: taken,
    };
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

  let userId: string;
  try {
    // Role is set here, never read from the form: registration always creates
    // an attendee, so nobody can post role=admin and promote themselves.
    const user = await prisma.user.create({
      data: { name, email, phone, passwordHash, role: "attendee" },
      select: { id: true },
    });
    userId = user.id;
  } catch (error) {
    // Two people registering the same address at once still trips the unique
    // index, so report it instead of returning a 500.
    if ((error as { code?: string }).code === "P2002") {
      return {
        error: "An account with that email already exists. Sign in instead.",
        fields: taken,
      };
    }
    throw error;
  }

  await setSessionCookie(userId);

  // The account exists now, so a failed email must not be reported as a failed
  // registration: the verification page offers a resend instead.
  let sent = true;
  try {
    await issueVerificationCode(userId);
  } catch {
    sent = false;
  }

  redirect(sent ? "/verify-email" : "/verify-email?send=failed");
}

export async function signInAction(
  _previous: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const raw = {
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  };

  const parsed = signInSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
      fields: { email: raw.email },
    };
  }

  const { email, password } = parsed.data;
  const limitKey = `signin:${email}`;
  const limit = takeRateLimit(
    limitKey,
    SIGN_IN_LIMIT,
    SIGN_IN_WINDOW_MINUTES * 60 * 1000,
  );
  if (!limit.allowed) {
    const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
    return {
      error: `Too many sign-in attempts. Try again in about ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
      fields: { email },
    };
  }

  const user = await prisma.user.findUnique({ where: { email } });
  const matches = await bcrypt.compare(
    password,
    user?.passwordHash ?? DUMMY_PASSWORD_HASH,
  );

  if (!user || !matches) {
    return { error: GENERIC_SIGN_IN_ERROR, fields: { email } };
  }

  // The password was right, so hand back the reservation taken above. A
  // successful sign-in must not bring the account closer to a lockout.
  releaseRateLimit(limitKey);

  // US-22. The password was right, so naming the reason tells the account
  // holder what happened without telling a stranger which emails exist.
  if (!user.isActive) {
    return {
      error: "This account has been deactivated. Ask an admin to reactivate it.",
      fields: { email },
    };
  }

  // The cookie carries the account's current password version, so a reset made
  // later invalidates it without touching a session table.
  await setSessionCookie(user.id, user.sessionEpoch);
  redirect("/");
}

export async function signOutAction() {
  await clearSessionCookie();
  redirect("/");
}

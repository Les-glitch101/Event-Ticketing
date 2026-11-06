"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";

import type { AuthState } from "@/lib/auth-types";
import { prisma } from "@/lib/prisma";
import { clearSessionCookie, setSessionCookie } from "@/lib/session";
import { registerSchema, signInSchema } from "@/lib/validation";

const BCRYPT_COST = 12;

// BR-14: a failed sign-in never says which field was wrong, so the form cannot
// be used to find out which email addresses have accounts.
const GENERIC_SIGN_IN_ERROR = "Email or password is incorrect.";

function fieldErrorsFrom(issues: { path: PropertyKey[]; message: string }[]) {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "form");
    if (!errors[key]) {
      errors[key] = issue.message;
    }
  }
  return errors;
}

export async function registerAction(
  _previous: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const raw = {
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  };

  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
      fields: { name: raw.name, email: raw.email },
    };
  }

  const { name, email, password } = parsed.data;
  const taken = { name, email };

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
      data: { name, email, passwordHash, role: "attendee" },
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
  redirect("/");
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
  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) {
    return { error: GENERIC_SIGN_IN_ERROR, fields: { email } };
  }

  const matches = await bcrypt.compare(password, user.passwordHash);
  if (!matches) {
    return { error: GENERIC_SIGN_IN_ERROR, fields: { email } };
  }

  await setSessionCookie(user.id);
  redirect("/");
}

export async function signOutAction() {
  await clearSessionCookie();
  redirect("/");
}

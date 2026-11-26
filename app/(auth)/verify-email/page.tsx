import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { EmailSpamHint } from "@/components/email-hint";
import { resendWaitSeconds } from "@/lib/email-verification";
import { maskEmail } from "@/lib/otp";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";

import { VerifyEmailForm } from "./verify-email-form";

export const metadata: Metadata = {
  title: "Verify your email | Event Ticketing",
};

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ send?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      email: true,
      emailVerifiedAt: true,
      emailVerification: { select: { createdAt: true, previewCode: true } },
    },
  });

  if (!account) {
    redirect("/signin");
  }
  if (account.emailVerifiedAt) {
    redirect("/");
  }

  const { send } = await searchParams;
  const waitSeconds = account.emailVerification
    ? await resendWaitSeconds(user.id)
    : 0;

  // This value only exists when lib/email.ts took the development preview path;
  // production never writes it, and the check here is belt and braces.
  const previewCode =
    process.env.NODE_ENV === "production"
      ? null
      : (account.emailVerification?.previewCode ?? null);

  return (
    <main className="page narrow">
      <h1>Verify your email</h1>
      <p className="lede">
        We sent a 6-digit code to {maskEmail(account.email)}. Enter it below to
        finish setting up your account.
      </p>

      <EmailSpamHint />

      {send === "failed" ? (
        <p className="notice">
          The email could not be sent. Ask for a new code below.
        </p>
      ) : null}

      {previewCode ? (
        <p className="notice" role="status">
          <strong>Development only.</strong> Email is not configured, so no
          message was sent. Your code is <code>{previewCode}</code>.
        </p>
      ) : null}

      <VerifyEmailForm waitSeconds={waitSeconds} />
    </main>
  );
}

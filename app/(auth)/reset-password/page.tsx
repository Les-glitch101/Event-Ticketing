import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";

import { ResetPasswordForm } from "./reset-password-form";

export const metadata: Metadata = {
  title: "Choose a new password | Event Ticketing",
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const { email } = await searchParams;
  if (!email) {
    redirect("/forgot-password");
  }

  // Same development preview as the verify page: only when no SMS provider is
  // configured and not in production. In production this is always null.
  const account = await prisma.user.findUnique({
    where: { email },
    select: { passwordReset: { select: { previewCode: true } } },
  });
  const previewCode =
    process.env.NODE_ENV === "production"
      ? null
      : (account?.passwordReset?.previewCode ?? null);

  return (
    <main className="page narrow">
      <h1>Choose a new password</h1>
      <p className="lede">
        If an account exists for {email} with a confirmed cell number, a
        6-digit code is on its way there. Enter it with your new password.
      </p>

      {previewCode ? (
        <p className="notice" role="status">
          <strong>Development only.</strong> SMS is not configured, so no text
          was sent. Your code is <code>{previewCode}</code>.
        </p>
      ) : null}

      <ResetPasswordForm email={email} />

      <p className="switch">
        No code? <Link href="/forgot-password">Ask again</Link>, or{" "}
        <Link href="/signin">sign in</Link>.
      </p>
    </main>
  );
}

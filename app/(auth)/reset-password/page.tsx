import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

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

  return (
    <main className="page narrow">
      <h1>Choose a new password</h1>
      <p className="lede">
        If an account exists for {email} with a confirmed cell number, a
        6-digit code is on its way there. Enter it with your new password.
      </p>

      <ResetPasswordForm email={email} />

      <p className="switch">
        No code? <Link href="/forgot-password">Ask again</Link>, or{" "}
        <Link href="/signin">sign in</Link>.
      </p>
    </main>
  );
}

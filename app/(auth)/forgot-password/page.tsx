import type { Metadata } from "next";
import Link from "next/link";

import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata: Metadata = {
  title: "Reset your password | Event Ticketing",
};

export default function ForgotPasswordPage() {
  return (
    <main className="page narrow">
      <h1>Reset your password</h1>
      <p className="lede">
        Enter the email you registered with. If that account has a confirmed
        cell number, we will text a 6-digit code to it.
      </p>

      <ForgotPasswordForm />

      <p className="switch">
        Remembered it? <Link href="/signin">Sign in</Link>.
      </p>
    </main>
  );
}

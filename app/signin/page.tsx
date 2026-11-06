import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/session";

import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = {
  title: "Sign in | Event Ticketing",
};

export default async function SignInPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect("/");
  }

  return (
    <main className="page narrow">
      <h1>Sign in</h1>
      <p className="lede">
        Use one of the seeded accounts listed in the README, or an account you
        registered yourself.
      </p>

      <SignInForm />

      <p className="switch">
        No account yet? <Link href="/register">Create one</Link>.
      </p>
    </main>
  );
}

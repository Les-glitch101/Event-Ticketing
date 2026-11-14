import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/session";

import { RegisterForm } from "./register-form";

export const metadata: Metadata = {
  title: "Create account | Event Ticketing",
};

export default async function RegisterPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect("/");
  }

  return (
    <main className="page narrow">
      <h1>Create account</h1>
      <p className="lede">
        New accounts are attendees: you can book and cancel tickets. Organiser
        and admin accounts come from the seed script, not this form.
      </p>

      <RegisterForm />

      <p className="switch">
        Already registered? <Link href="/signin">Sign in</Link>.
      </p>
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";

import { UpdatePhoneForm } from "./profile-forms";

export const metadata: Metadata = {
  title: "Your profile | Event Ticketing",
};

export default async function ProfilePage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { phone: true, emailVerifiedAt: true },
  });

  const phone = account?.phone ?? null;
  const verified = Boolean(account?.emailVerifiedAt);

  return (
    <main className="page narrow">
      <h1>Your profile</h1>
      <p className="lede">
        {user.name} · {user.email}
      </p>

      <p className="hint">
        Email ·{" "}
        {verified ? (
          <span className="tag">Verified</span>
        ) : (
          <span className="tag">Not verified</span>
        )}
      </p>

      <h2>Cell number</h2>
      <p className="hint">
        {phone ? phone : "No number saved yet."} Kept as contact information;
        it is not used to sign in.
      </p>

      <UpdatePhoneForm currentPhone={phone} />

      <p className="switch">
        Forgot your password? <Link href="/forgot-password">Reset it</Link>.
      </p>
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { maskPhone } from "@/lib/otp";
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
    select: { phone: true, phoneVerifiedAt: true },
  });

  const phone = account?.phone ?? null;
  const verified = Boolean(account?.phoneVerifiedAt);

  return (
    <main className="page narrow">
      <h1>Your profile</h1>
      <p className="lede">
        {user.name} · {user.email}
      </p>

      <h2>Cell number</h2>
      {phone ? (
        <p className="hint">
          {maskPhone(phone)} ·{" "}
          {verified ? (
            <span className="tag">Verified</span>
          ) : (
            <span className="tag">Not verified</span>
          )}
        </p>
      ) : (
        <p className="hint">No number saved yet.</p>
      )}
      {phone && !verified ? (
        <p className="notice">
          This number has not been confirmed.{" "}
          <Link href="/verify-phone">Enter the code</Link>.
        </p>
      ) : null}

      <UpdatePhoneForm currentPhone={phone} />

      <p className="switch">
        Forgot your password? <Link href="/forgot-password">Reset it</Link>.
      </p>
    </main>
  );
}

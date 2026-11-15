import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { maskPhone } from "@/lib/otp";
import { resendWaitSeconds } from "@/lib/phone-verification";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";

import { VerifyPhoneForm } from "./verify-phone-form";

export const metadata: Metadata = {
  title: "Verify your cell number | Event Ticketing",
};

export default async function VerifyPhonePage({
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
      phone: true,
      phoneVerifiedAt: true,
      phoneVerification: { select: { createdAt: true, previewCode: true } },
    },
  });

  if (!account?.phone) {
    redirect("/");
  }
  if (account.phoneVerifiedAt) {
    redirect("/");
  }

  const { send } = await searchParams;
  const waitSeconds = account.phoneVerification
    ? await resendWaitSeconds(user.id)
    : 0;

  // This value only exists when lib/sms.ts took the development preview path;
  // production never writes it, and the check here is belt and braces.
  const previewCode =
    process.env.NODE_ENV === "production"
      ? null
      : (account.phoneVerification?.previewCode ?? null);

  return (
    <main className="page narrow">
      <h1>Verify your cell number</h1>
      <p className="lede">
        We sent a 6-digit code to {maskPhone(account.phone)}. Enter it below to
        finish setting up your account.
      </p>

      {send === "failed" ? (
        <p className="notice">
          The SMS could not be sent. Ask for a new code below.
        </p>
      ) : null}

      {previewCode ? (
        <p className="notice" role="status">
          <strong>Development only.</strong> SMS is not configured, so no text
          was sent. Your code is <code>{previewCode}</code>.
        </p>
      ) : null}

      <VerifyPhoneForm waitSeconds={waitSeconds} />

    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { maskEmail } from "@/lib/otp";
import { pendingPhoneChange, phoneChangeWaitSeconds } from "@/lib/phone-change";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";

import { PhoneChangeCodeForm, UpdatePhoneForm } from "../profile-forms";

export const metadata: Metadata = {
  title: "Cell number | Event Ticketing",
};

export default async function CellNumberPage({
  searchParams,
}: {
  searchParams: Promise<{ phoneSaved?: string; draft?: string }>;
}) {
  const { phoneSaved, draft } = await searchParams;
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }

  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { phone: true },
  });
  const phone = account?.phone ?? null;
  // Cancelling or an expired code clears the pending row, so this falls back to
  // the number form with whatever was last typed already in the field.
  const { pending: change, expiredDropped } = await pendingPhoneChange(user.id);
  // The flag is only trusted on its own value, and only while no new change is
  // waiting: once a code is pending, "updated" would describe the previous one.
  const phoneSavedNotice = phoneSaved === "1" && !change;
  const phoneWaitSeconds = change ? await phoneChangeWaitSeconds(user.id) : 0;
  // Written only when lib/email.ts took the development preview path.
  const phonePreviewCode =
    process.env.NODE_ENV === "production" ? null : (change?.previewCode ?? null);

  return (
    <main className="page">
      <p className="crumb">
        <Link href="/profile">&larr; Your profile</Link>
      </p>
      <h1>Cell number</h1>
      <p className="lede">
        Contact information only: it is not used to sign in, and changing it is
        confirmed by a code sent to your account email.
      </p>

      <section className="panel">
        <p className="event-meta">{phone ?? "No number saved yet."}</p>

        {phoneSavedNotice ? (
          <p className="notice" role="status">
            Your cell number is updated.
          </p>
        ) : null}

        {change ? (
          <PhoneChangeCodeForm
            pendingPhone={change.phone}
            maskedEmail={maskEmail(user.email)}
            previewCode={phonePreviewCode}
            waitSeconds={phoneWaitSeconds}
          />
        ) : (
          <>
            {expiredDropped ? (
              <p className="notice" role="status">
                The last code expired, so that number was not saved. Enter it
                again below.
              </p>
            ) : null}
            <UpdatePhoneForm defaultPhone={draft ?? phone} />
          </>
        )}
      </section>
    </main>
  );
}

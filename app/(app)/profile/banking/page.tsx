import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { BankCodeForm, BankDetailsForm } from "@/components/bank-details-form";
import {
  bankDetailsWaitSeconds,
  pendingBankDetails,
  savedBankAccount,
} from "@/lib/bank-accounts";
import { maskAccount } from "@/lib/bank-rules";
import { maskEmail } from "@/lib/otp";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = {
  title: "Payment account | Event Ticketing",
};

export default async function BankingPage({
  searchParams,
}: {
  searchParams: Promise<{ bankSaved?: string }>;
}) {
  const { bankSaved } = await searchParams;
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }
  // Admins neither pay for tickets nor receive ticket money, so there is nothing
  // for them on this page; the action refuses them too.
  if (user.role === "admin") {
    redirect("/profile");
  }

  const attendee = user.role === "attendee";
  const savedBank = await savedBankAccount(user.id);
  const { pending: bankPending, expiredDropped: bankExpiredDropped } =
    await pendingBankDetails(user.id);
  const bankWaitSeconds = bankPending
    ? await bankDetailsWaitSeconds(user.id)
    : 0;
  // The flag is only trusted while nothing new is waiting: "saved" must describe
  // the details on the account now, not the ones a code is still confirming.
  const bankSavedNotice = bankSaved === "1" && !bankPending;
  const bankPreviewCode =
    process.env.NODE_ENV === "production"
      ? null
      : (bankPending?.previewCode ?? null);

  return (
    <main className="page">
      <p className="crumb">
        <Link href="/profile">&larr; Your profile</Link>
      </p>
      <h1>{attendee ? "Payment account" : "Payout account"}</h1>
      <p className="lede">
        {attendee
          ? "The bank account the simulated ticket debit comes from."
          : "Where a settlement would go once ticket sales close at the event's start."}{" "}
        Only the last four digits are stored, and saving a change is confirmed by
        a code sent to your account email.
      </p>

      <section className="panel">
        <div className="panel-head">
          <h2>Saved account</h2>
          <span className="tag">
            {savedBank
              ? maskAccount(savedBank.bankName, savedBank.accountLast4)
              : "Not saved"}
          </span>
        </div>

        {bankSavedNotice ? (
          <p className="notice" role="status">
            Your banking details are saved.
          </p>
        ) : null}

        {bankPending ? (
          <BankCodeForm
            bankName={bankPending.bankName}
            accountLast4={bankPending.accountLast4}
            maskedEmail={maskEmail(user.email)}
            previewCode={bankPreviewCode}
            waitSeconds={bankWaitSeconds}
          />
        ) : (
          <>
            {bankExpiredDropped ? (
              <p className="notice" role="status">
                The last code expired, so those details were not saved.
              </p>
            ) : null}
            <BankDetailsForm saved={savedBank} />
          </>
        )}
      </section>
    </main>
  );
}

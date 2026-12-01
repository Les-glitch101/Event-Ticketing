import type { Metadata } from "next";
import Link from "next/link";

import { EventForm } from "@/components/event-form";
import { requireOrganiser } from "@/lib/access";
import { savedBankAccount } from "@/lib/bank-accounts";
import { createEventAction } from "@/lib/actions/events";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "New event | Event Ticketing",
};

export default async function NewEventPage() {
  const user = await requireOrganiser();
  const payout = await savedBankAccount(user.id);

  return (
    <main className="page">
      <p className="crumb">
        <Link href="/organiser">&larr; My events</Link>
      </p>

      <h1>New event</h1>
      <p className="lede">
        This saves as a draft. Add ticket types on the next screen, then publish
        when the seats add up. Nothing is visible to attendees until you do.
      </p>

      {payout || user.role !== "organiser" ? null : (
        <p className="notice">
          Add your payout banking details in{" "}
          <Link href="/profile/banking">your profile</Link> so a settlement has
          somewhere to go. Sales can start without them; the payout cannot.
        </p>
      )}

      <div className="form-wrap">
        <EventForm
          action={createEventAction}
          submitLabel="Create draft"
          pendingLabel="Creating..."
        />
      </div>
    </main>
  );
}

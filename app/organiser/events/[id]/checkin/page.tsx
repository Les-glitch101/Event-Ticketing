import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CheckInForm } from "@/components/checkin-form";
import { requireManager } from "@/lib/access";
import { scanTicketAction } from "@/lib/actions/checkin";
import { checkinStats, checkinWindow } from "@/lib/checkin";
import { formatWhen } from "@/lib/datetime";
import { findOwnedEvent } from "@/lib/events";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Check-in | Event Ticketing",
};

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function CheckInPage({ params }: PageProps) {
  const user = await requireManager();
  const { id } = await params;

  const event = await findOwnedEvent(user, id);
  if (!event) {
    notFound();
  }

  const { used, issued } = await checkinStats(event.id);
  const { opensAt, closesAt } = checkinWindow(event.startsAt, event.endsAt);
  const now = new Date();
  const open = now >= opensAt && now <= closesAt;

  return (
    <main className="page">
      <p className="crumb">
        <Link href={`/organiser/events/${event.id}`}>
          &larr; {event.title}
        </Link>
      </p>

      <div className="panel-head">
        <div>
          <h1>Check-in</h1>
          <p className="event-meta">
            {event.title} &middot; {formatWhen(event.startsAt)}
          </p>
        </div>
        <span className={open ? "badge badge-open" : "badge badge-used"}>
          {open ? "Open" : "Closed"}
        </span>
      </div>

      <p className="event-meta">
        {used} of {issued} tickets checked in
      </p>

      {event.status !== "published" ? (
        <section className="panel">
          <h2>Not open yet</h2>
          <p>
            {event.status === "cancelled"
              ? "This event was cancelled, so there is no door to work."
              : "Publish the event before opening the door. A draft has no tickets to scan."}
          </p>
        </section>
      ) : (
        <>
          <section className="panel">
            <h2>Scan a ticket</h2>
            <p className="hint">
              Scanning opens {formatWhen(opensAt)} and closes{" "}
              {formatWhen(closesAt)}, two hours before the start and three hours
              after the end.
            </p>
            <CheckInForm action={scanTicketAction} eventId={event.id} />
          </section>

          <p className="hint">
            Every scan against a real ticket is logged with its result, so a
            refused code can be traced back to a time and an account.
          </p>
        </>
      )}
    </main>
  );
}

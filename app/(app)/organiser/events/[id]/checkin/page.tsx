import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CheckinCountdown } from "@/components/checkin-countdown";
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

      {event.status === "published" ? (
        <p className="hint">
          No signal at the door?{" "}
          <Link href={`/organiser/events/${event.id}/door`}>
            Open the offline door
          </Link>{" "}
          once while connected and it keeps working without a network.
        </p>
      ) : null}

      {event.status !== "published" ? (
        <section className="panel">
          <h2>Not open yet</h2>
          <p>
            {event.status === "cancelled"
              ? "This event was cancelled, so there is no door to work."
              : "Publish the event before opening the door. A draft has no tickets to scan."}
          </p>
        </section>
      ) : open ? (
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
      ) : event.endsAt < now ? (
        // A finished event never reopens. The dashboard is where its numbers
        // live, so that is the link offered instead of a door that cannot work.
        <section className="panel">
          <h2>This event has finished</h2>
          <p>
            It ended on {formatWhen(event.endsAt)}, so check-in is closed for
            good. Every ticket and scan is still on record on the dashboard.
          </p>
          <div className="actions">
            <Link
              className="btn"
              href={`/organiser/events/${event.id}/dashboard`}
            >
              See the results
            </Link>
          </div>
        </section>
      ) : (
        // The door is shut, so there is nothing here to press. Offering the
        // camera and the code box anyway made them look broken when every
        // scan was refused; the times below say when they come back.
        <section className="panel">
          <h2>Scanning has not opened yet</h2>
          <p>
            The door opens at {formatWhen(opensAt)}, two hours before the start.
          </p>
          <p className="event-meta">
            Scanning opens in{" "}
            <CheckinCountdown opensAt={opensAt.toISOString()} />.
          </p>
          <p className="hint">
            The code box and the camera appear while the door is open, from{" "}
            {formatWhen(opensAt)} until {formatWhen(closesAt)}. A code typed
            before then would only be refused, so the form is not shown.
          </p>
        </section>
      )}
    </main>
  );
}

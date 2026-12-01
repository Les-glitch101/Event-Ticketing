import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DoorClient } from "@/components/door-client";
import { requireOrganiser } from "@/lib/access";
import { checkinWindow } from "@/lib/checkin";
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
  const user = await requireOrganiser();
  const { id } = await params;

  const event = await findOwnedEvent(user, id);
  if (!event) {
    notFound();
  }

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

      {event.status !== "published" ? (
        <section className="panel">
          <h2>Not open yet</h2>
          <p>
            {event.status === "cancelled"
              ? "This event was cancelled, so there is no door to work."
              : "Publish the event before opening the door. A draft has no tickets to scan."}
          </p>
        </section>
      ) : now > closesAt ? (
        // A finished event never reopens. The dashboard is where its numbers
        // live, so that is the link offered instead of a door that cannot work.
        <section className="panel">
          <h2>This event has finished</h2>
          <p>
            It ended on {formatWhen(event.endsAt)}, and scanning closed at{" "}
            {formatWhen(closesAt)}. Every ticket and scan is still on record on
            the dashboard.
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
        // One door for both cases. The page below decides on the device, so it
        // keeps working when the signal drops; there is no separate offline
        // door to find first. It also holds the countdown before the window
        // opens, from the signed bundle's own times.
        <>
          <section className="panel">
            <h2>Scan a ticket</h2>
            <DoorClient eventId={event.id} />
          </section>

          <p className="hint">
            Every scan against a real ticket is logged with its result, whether
            it reaches the server straight away or with the queue, so a refused
            code can be traced back to a time and an account.
          </p>
        </>
      )}
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DoorClient } from "@/components/door-client";
import { requireManager } from "@/lib/access";
import { formatWhen } from "@/lib/datetime";
import { findOwnedEvent } from "@/lib/events";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Offline door | Event Ticketing",
};

type PageProps = {
  params: Promise<{ id: string }>;
};

// The same door as /checkin, but decided on the device from a signed bundle, so
// it keeps working where the signal does not.
export default async function DoorPage({ params }: PageProps) {
  const user = await requireManager();
  const { id } = await params;

  const event = await findOwnedEvent(user, id);
  if (!event) {
    notFound();
  }

  return (
    <main className="page">
      <p className="crumb">
        <Link href={`/organiser/events/${event.id}/checkin`}>
          &larr; {event.title}
        </Link>
      </p>

      <div className="panel-head">
        <div>
          <h1>Offline door</h1>
          <p className="event-meta">
            {event.title} &middot; {formatWhen(event.startsAt)}
          </p>
        </div>
      </div>

      {event.status !== "published" ? (
        <section className="panel">
          <h2>Not open yet</h2>
          <p>
            {event.status === "cancelled"
              ? "This event was cancelled, so there is no door to work."
              : "Publish the event before taking a door bundle."}
          </p>
        </section>
      ) : (
        <section className="panel">
          <DoorClient eventId={event.id} />
        </section>
      )}
    </main>
  );
}

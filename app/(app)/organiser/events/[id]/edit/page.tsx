import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { EventForm } from "@/components/event-form";
import { requireOrganiser } from "@/lib/access";
import { updateEventAction } from "@/lib/actions/events";
import { toLocalInputValue } from "@/lib/datetime";
import { findOwnedEvent } from "@/lib/events";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Edit event | Event Ticketing",
};

export default async function EditEventPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireOrganiser();
  const { id } = await params;

  const event = await findOwnedEvent(user, id);
  if (!event) {
    notFound();
  }
  if (event.status === "cancelled") {
    redirect(`/organiser/events/${event.id}`);
  }

  return (
    <main className="page">
      <p className="crumb">
        <Link href={`/organiser/events/${event.id}`}>
          &larr; Back to the event
        </Link>
      </p>

      <h1>Edit event details</h1>
      <p className="lede">
        Lowering the capacity does not touch tickets already sold, but it cannot
        drop below the seats allocated to ticket types.
      </p>

      <div className="form-wrap">
        <EventForm
          action={updateEventAction}
          eventId={event.id}
          initial={{
            title: event.title,
            venue: event.venue,
            location: event.location ?? "",
            description: event.description ?? "",
            startsAt: toLocalInputValue(event.startsAt),
            endsAt: toLocalInputValue(event.endsAt),
            capacity: String(event.capacity),
          }}
          submitLabel="Save changes"
          pendingLabel="Saving..."
        />
      </div>
    </main>
  );
}

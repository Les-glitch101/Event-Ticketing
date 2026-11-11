import type { Metadata } from "next";
import Link from "next/link";

import { requireManager } from "@/lib/access";
import { formatWhen } from "@/lib/datetime";
import { listMyEvents } from "@/lib/events";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "My events | Event Ticketing",
};

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  published: "Published",
  cancelled: "Cancelled",
};

export default async function OrganiserPage() {
  const user = await requireManager();
  const events = await listMyEvents(user);
  // An admin reaches every event, so the same page must not call that "my".
  const admin = user.role === "admin";

  const sold = await prisma.ticket.groupBy({
    by: ["eventId"],
    where: {
      eventId: { in: events.map((event) => event.id) },
      status: { in: ["valid", "used"] },
    },
    _count: { _all: true },
  });
  const soldByEvent = new Map(sold.map((row) => [row.eventId, row._count._all]));

  return (
    <main className="page">
      <div className="panel-head">
        <div>
          <p className="eyebrow">{admin ? "Admin" : "Organiser"}</p>
          <h1>{admin ? "All events" : "My events"}</h1>
          <p className="lede">
            {admin
              ? "Every event, whichever organiser owns it, because an admin reaches them all. The admin screen is where accounts and roles are managed."
              : "A draft stays invisible to attendees. Only your own events appear here, enforced in the queries rather than hidden on the page."}
          </p>
        </div>
        <Link className="btn" href="/organiser/events/new">
          New event
        </Link>
      </div>

      {events.length === 0 ? (
        <section className="panel">
          <h2>No events yet</h2>
          <p>
            Create one, set the seats aside on a ticket type or two, then
            publish it when the numbers add up.
          </p>
        </section>
      ) : (
        <ul className="event-list">
          {events.map((event) => {
            const allocated = event.ticketTypes.reduce(
              (total, type) => total + type.quantity,
              0,
            );
            const soldCount = soldByEvent.get(event.id) ?? 0;

            return (
              <li className="event-card" key={event.id}>
                <div className="panel-head">
                  <h3>{event.title}</h3>
                  <span className={`badge badge-${event.status}`}>
                    {STATUS_LABEL[event.status] ?? event.status}
                  </span>
                </div>

                <p className="event-meta">
                  {formatWhen(event.startsAt)} &middot; {event.venue}
                </p>

                <p className="event-meta">
                  {event.ticketTypes.length === 0
                    ? "No ticket types yet"
                    : `${event.ticketTypes.length} ticket ${
                        event.ticketTypes.length === 1 ? "type" : "types"
                      }`}
                  {" · "}
                  {allocated} of {event.capacity} seats allocated
                </p>

                <p className={soldCount > 0 ? "seats" : "seats seats-none"}>
                  {soldCount} of {event.capacity} tickets sold
                  {soldCount >= event.capacity ? " · sold out" : ""}
                </p>

                <div className="actions">
                  <Link
                    className="btn btn-quiet"
                    href={`/organiser/events/${event.id}`}
                  >
                    Manage
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

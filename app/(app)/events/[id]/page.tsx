import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BookTicketForm } from "@/components/book-ticket-form";
import { bookTicketsAction } from "@/lib/actions/tickets";
import { MAX_TICKETS_PER_BOOKING } from "@/lib/booking";
import { formatRand, formatWhen } from "@/lib/datetime";
import { findPublicEvent, soldByType } from "@/lib/events";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ booked?: string; email?: string }>;
};

// The event name belongs in the tab title, so a link shared in a group chat
// still says what it is.
export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const event = await findPublicEvent((await params).id);
  if (!event) {
    return { title: "Event not found | Event Ticketing" };
  }

  return {
    title: `${event.title} | Event Ticketing`,
    description:
      event.description ?? `${formatWhen(event.startsAt)} at ${event.venue}.`,
  };
}

export default async function EventPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const { booked, email } = await searchParams;

  // US-07: the same gate the public list uses. A draft, a cancelled event or
  // one that has already started is not found, so a copied link shows nothing.
  const event = await findPublicEvent(id);
  if (!event) {
    notFound();
  }

  // Cancelled tickets return their seat, so only valid and used ones count.
  const [sold, user] = await Promise.all([
    soldByType(event.id),
    getCurrentUser(),
  ]);
  const soldTotal = [...sold.values()].reduce(
    (total, count) => total + count,
    0,
  );
  const remaining = Math.max(event.capacity - soldTotal, 0);

  const types = event.ticketTypes.map((type) => ({
    id: type.id,
    name: type.name,
    priceCents: type.priceCents,
    left: Math.max(type.quantity - (sold.get(type.id) ?? 0), 0),
  }));

  const bookedCodes = booked ? booked.split(",").filter(Boolean) : [];

  return (
    <main className="page">
      <p className="crumb">
        <Link href="/">&larr; All events</Link>
      </p>

      <div className="panel-head">
        <div>
          <h1>{event.title}</h1>
          <p className="event-meta">
            {formatWhen(event.startsAt)} &middot; {event.venue}
          </p>
        </div>
        <span
          className={remaining > 0 ? "badge badge-open" : "badge badge-full"}
        >
          {remaining > 0 ? `${remaining} left` : "Sold out"}
        </span>
      </div>

      {event.description ? <p className="lede">{event.description}</p> : null}

      <dl className="facts">
        <div>
          <dt>Starts</dt>
          <dd>{formatWhen(event.startsAt)}</dd>
        </div>
        <div>
          <dt>Ends</dt>
          <dd>{formatWhen(event.endsAt)}</dd>
        </div>
        <div>
          <dt>Venue</dt>
          <dd>{event.venue}</dd>
        </div>
        <div>
          <dt>Seats</dt>
          <dd>
            {remaining} of {event.capacity} left
          </dd>
        </div>
      </dl>

      {bookedCodes.length > 0 ? (
        <section className="panel">
          <h2>{bookedCodes.length === 1 ? "Your ticket" : "Your tickets"}</h2>
          <p>
            Reserved and in your name. Open the ticket for the QR code the door
            scans, or find it later under My tickets.
          </p>
          <ul className="list-plain">
            {bookedCodes.map((code) => (
              <li key={code}>
                <Link href={`/tickets/${code}`}>{code}</Link>
              </li>
            ))}
          </ul>

          {email === "sent" ? (
            <p className="notice" role="status">
              The PDF tickets and a calendar invite are on their way to your
              account email.
            </p>
          ) : email === "preview" ? (
            <p className="notice" role="status">
              <strong>Development only.</strong> Email is not configured, so the
              ticket email was printed in the server terminal instead.
            </p>
          ) : email === "failed" ? (
            <p className="notice">
              The tickets are reserved, but the email could not be sent. Use
              &ldquo;Email ticket again&rdquo; from My tickets.
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="panel">
        <div className="panel-head">
          <h2>Ticket types</h2>
          <span className="tag">
            {remaining} of {event.capacity} seats left
          </span>
        </div>
        <p className="hint">
          One ticket is one seat. A type stays listed once it is gone, so you can
          still see what was on sale.
        </p>

        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Type</th>
                <th className="num">Price</th>
                <th className="num">Seats left</th>
              </tr>
            </thead>
            <tbody>
              {types.map((type) => (
                <tr key={type.id}>
                  <td>{type.name}</td>
                  <td className="num">{formatRand(type.priceCents)}</td>
                  <td className={type.left > 0 ? "num" : "num seats-none"}>
                    {type.left > 0 ? type.left : "Sold out"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h2>Reserve a ticket</h2>

        {remaining === 0 || !types.some((type) => type.left > 0) ? (
          <p className="empty">
            This event is sold out. Seats come back if someone cancels, so it is
            worth another look closer to the night.
          </p>
        ) : user?.role === "attendee" ? (
          <BookTicketForm
            action={bookTicketsAction}
            eventId={event.id}
            types={types}
            max={MAX_TICKETS_PER_BOOKING}
          />
        ) : user ? (
          <p className="hint">
            You are signed in as {user.role}. Reserving a seat is an attendee
            action, so there is no booking form here. An organiser creates and
            runs events; an admin runs accounts.
          </p>
        ) : (
          <>
            <p className="hint">
              Sign in to reserve a ticket, or create an account first. Booking
              takes one click afterwards.
            </p>
            <div className="actions">
              <Link className="btn" href="/signin">
                Sign in
              </Link>
              <Link className="btn btn-quiet" href="/register">
                Create account
              </Link>
            </div>
          </>
        )}
      </section>
    </main>
  );
}

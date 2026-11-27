import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BookTicketForm } from "@/components/book-ticket-form";
import {
  bookTicketsAction,
  releaseReservationAction,
} from "@/lib/actions/tickets";
import {
  activeHoldsByType,
  liveHoldsFor,
  MAX_TICKETS_PER_BOOKING,
  PAYMENT_HOLD_MINUTES,
} from "@/lib/booking";
import { formatTimeUntil } from "@/lib/countdown";
import { formatRand, formatWhen } from "@/lib/datetime";
import { findPublicEvent, soldByType } from "@/lib/events";
import { getCurrentUser } from "@/lib/session";
import { getStudentVerification } from "@/lib/student-verification";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ released?: string }>;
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
  const { released } = await searchParams;

  // US-07: the same gate the public list uses. A draft, a cancelled event or
  // one that has already started is not found, so a copied link shows nothing.
  const event = await findPublicEvent(id);
  if (!event) {
    notFound();
  }

  // Cancelled tickets return their seat, so only valid and used ones count.
  const [sold, held, user] = await Promise.all([
    soldByType(event.id),
    activeHoldsByType(event.id),
    getCurrentUser(),
  ]);
  const studentVerification =
    user?.role === "attendee" ? await getStudentVerification(user.id) : null;
  // An unpaid reservation has no ticket behind it, so nothing else on this
  // page shows it. Without this list a person who leaves the checkout has no
  // way back to it and no way to free the seats before the hold runs out.
  const holds =
    user?.role === "attendee" ? await liveHoldsFor(user.id, event.id) : [];
  const soldTotal = [...sold.values()].reduce(
    (total, count) => total + count,
    0,
  );
  const heldTotal = [...held.values()].reduce(
    (total, count) => total + count,
    0,
  );
  const remaining = Math.max(event.capacity - soldTotal - heldTotal, 0);

  const types = event.ticketTypes.map((type) => ({
    id: type.id,
    name: type.name,
    priceCents: type.priceCents,
    requiresStudentVerification: type.requiresStudentVerification,
    left: Math.max(
      type.quantity - (sold.get(type.id) ?? 0) - (held.get(type.id) ?? 0),
      0,
    ),
  }));

  return (
    <main className="page">
      <p className="crumb">
        <Link href="/">&larr; All events</Link>
      </p>

      {released === "1" ? (
        <p className="notice">
          Seats released. They can be booked again now.
        </p>
      ) : null}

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
        {event.location ? (
          <div>
            <dt>Location</dt>
            <dd>{event.location}</dd>
          </div>
        ) : null}
        <div>
          <dt>Seats</dt>
          <dd>
            {remaining} of {event.capacity} left
          </dd>
        </div>
      </dl>

      <section className="panel">
        <div className="panel-head">
          <h2>Ticket types</h2>
          <span className="tag">
            {remaining} of {event.capacity} seats left
          </span>
        </div>
        <p className="hint">
          One ticket is one seat. A type stays listed once it is gone, so you can
          still see what was on sale. Seats held while someone is paying are not
          counted as left.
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

      {holds.length > 0 ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Your seats are still held</h2>
            <span className="tag">{PAYMENT_HOLD_MINUTES} minute hold</span>
          </div>
          <p className="hint">
            Leaving the checkout does not give these seats back. They stay
            yours until the hold runs out, so finish the payment or release
            them now. One ticket is issued only after payment.
          </p>
          <ul className="event-list">
            {holds.map((hold) => (
              <li className="event-card" key={hold.reference}>
                <div className="ticket-head">
                  <h3>
                    {hold.ticketType.name} &times; {hold.quantity}
                  </h3>
                  <span className="badge badge-draft">Awaiting payment</span>
                </div>
                <p className="event-meta">
                  {formatRand(hold.totalCents)} &middot; held for another{" "}
                  {formatTimeUntil(hold.expiresAt.getTime())}, until{" "}
                  {formatWhen(hold.expiresAt)}
                </p>
                <div className="actions">
                  <Link
                    className="btn"
                    href={`/checkout/${encodeURIComponent(hold.reference)}`}
                  >
                    Continue to payment
                  </Link>
                  <form action={releaseReservationAction}>
                    <input
                      type="hidden"
                      name="reference"
                      value={hold.reference}
                    />
                    <button className="btn btn-quiet" type="submit">
                      Release seats now
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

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
            studentVerified={
              studentVerification?.studentVerificationStatus === "verified"
            }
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

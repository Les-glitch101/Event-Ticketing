import type { Metadata } from "next";
import Link from "next/link";

import { EmailSpamHint } from "@/components/email-hint";
import { TicketResendButton } from "@/components/ticket-resend";

import { requireAttendee } from "@/lib/access";
import {
  cancelTicketAction,
  releaseReservationAction,
} from "@/lib/actions/tickets";
import { liveHoldsFor } from "@/lib/booking";
import { formatTimeUntil } from "@/lib/countdown";
import { formatRand, formatWhen } from "@/lib/datetime";
import { ticketEmailWaitSeconds } from "@/lib/ticket-email-rules";
import { listMyTickets } from "@/lib/tickets";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "My tickets | Event Ticketing",
};

const STATUS_LABEL: Record<string, string> = {
  valid: "Valid",
  used: "Used",
  cancelled: "Cancelled",
};

const STATUS_CLASS: Record<string, string> = {
  valid: "badge badge-open",
  used: "badge badge-used",
  cancelled: "badge badge-cancelled",
};

type Ticket = Awaited<ReturnType<typeof listMyTickets>>[number];
type PageProps = {
  searchParams: Promise<{
    cancelled?: string;
    problem?: string;
    released?: string;
    resent?: string;
  }>;
};

function TicketCard({ ticket }: { ticket: Ticket }) {
  const { event } = ticket;
  // An event that has started, or been cancelled, no longer has a public page,
  // so the title is only a link while there is something to open.
  const openable = event.status === "published" && event.startsAt > new Date();
  // A finished event cannot take a cancellation: the seat would go back on sale
  // for a night that has already happened.
  const past = event.endsAt < new Date();

  return (
    <li className="event-card">
      <div className="ticket-head">
        <h3>
          {openable ? (
            <Link href={`/events/${event.id}`}>{event.title}</Link>
          ) : (
            event.title
          )}
        </h3>
        <span className={STATUS_CLASS[ticket.status] ?? "badge"}>
          {STATUS_LABEL[ticket.status] ?? ticket.status}
        </span>
      </div>

      <p className="event-meta">
        {formatWhen(event.startsAt)} &middot; {event.venue}
      </p>
      <p className="event-meta">
        {ticket.ticketType.name} &middot; {formatRand(ticket.pricePaidCents)}
        {ticket.discountCode ?
          ` (${ticket.discountCode.code})`
        : ticket.pricePaidCents < ticket.ticketType.priceCents
          ? ` (was ${formatRand(ticket.ticketType.priceCents)})`
          : ""}
      </p>
      <p className="ticket-code">
        <Link href={`/tickets/${ticket.code}`}>{ticket.code}</Link>
      </p>

      {ticket.status === "valid" ? (
        <TicketResendButton
          ticketId={ticket.id}
          waitSeconds={ticketEmailWaitSeconds(ticket.id)}
        />
      ) : null}

      {ticket.status === "used" && ticket.checkedInAt ? (
        <p className="event-meta">
          Checked in {formatWhen(ticket.checkedInAt)}
        </p>
      ) : null}

      {ticket.status === "valid" && !past ? (
        <details className="details">
          <summary>Cancel this ticket</summary>
          <p className="hint">
            The seat goes back on sale. Cancellation closes 48 hours before the
            event starts, so this only works until then.
          </p>
          <form action={cancelTicketAction}>
            <input type="hidden" name="ticketId" value={ticket.id} />
            <button className="btn btn-quiet btn-small" type="submit">
              Yes, cancel this ticket
            </button>
          </form>
        </details>
      ) : null}
    </li>
  );
}

export default async function MyTicketsPage({ searchParams }: PageProps) {
  const user = await requireAttendee();
  const { cancelled, problem, released, resent } = await searchParams;
  const tickets = await listMyTickets(user);
  // A reservation has no ticket yet, so it would otherwise be invisible
  // here until the hold expired and the seats went back on sale.
  const holds = await liveHoldsFor(user.id);

  const now = new Date();
  const upcoming = tickets.filter((ticket) => ticket.event.startsAt >= now);
  const past = tickets.filter((ticket) => ticket.event.startsAt < now);

  return (
    <main className="page">
      <header className="hero">
        <p className="eyebrow">Attendee</p>
        <h1>My tickets</h1>
        <p className="lede">
          Every ticket you hold, including the ones you have used or cancelled.
          Only your own appear here.
        </p>
      </header>

      <EmailSpamHint />

      {cancelled ? (
        <p className="notice">
          Ticket {cancelled} is cancelled and the seat is back on sale.
        </p>
      ) : null}

      {released === "1" ? (
        <p className="notice">
          Seats released. Nothing was charged, and they can be booked again.
        </p>
      ) : null}

      {problem ? (
        <p className="form-error" role="alert">
          {problem}
        </p>
      ) : null}

      {resent === "sent" ? (
        <p className="notice" role="status">
          The ticket PDF and calendar invite have been emailed to your account
          address. If it has not arrived in a few minutes, check your spam
          folder.
        </p>
      ) : resent === "preview" ? (
        <p className="notice" role="status">
          <strong>Development only.</strong> Email is not configured, so the
          ticket email was printed in the server terminal instead.
        </p>
      ) : null}

      {holds.length > 0 ? (
        <>
          <h2 className="section-title">Waiting for payment</h2>
          <ul className="event-list">
            {holds.map((hold) => (
              <li className="event-card" key={hold.reference}>
                <div className="ticket-head">
                  <h3>{hold.event.title}</h3>
                  <span className="badge badge-draft">Awaiting payment</span>
                </div>
                <p className="event-meta">
                  {hold.ticketType.name} &times; {hold.quantity} &middot;{" "}
                  {formatRand(hold.totalCents)}
                </p>
                <p className="event-meta">
                  No ticket yet: these seats are held for another{" "}
                  {formatTimeUntil(hold.expiresAt.getTime())}, until{" "}
                  {formatWhen(hold.expiresAt)}.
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
                    <input type="hidden" name="returnTo" value="tickets" />
                    <button className="btn btn-quiet" type="submit">
                      Release seats now
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {tickets.length === 0 && holds.length === 0 ? (
        <section className="panel">
          <h2>No tickets yet</h2>
          <p>
            Find something on the events list and reserve a seat. Your tickets
            show up here straight afterwards.
          </p>
          <p>
            <Link className="btn" href="/">
              Browse events
            </Link>
          </p>
        </section>
      ) : null}

      {upcoming.length > 0 ? (
        <>
          <h2 className="section-title">Upcoming</h2>
          <ul className="event-list">
            {upcoming.map((ticket) => (
              <TicketCard key={ticket.id} ticket={ticket} />
            ))}
          </ul>
        </>
      ) : null}

      {past.length > 0 ? (
        <>
          <h2 className="section-title">Past</h2>
          <ul className="event-list">
            {past.map((ticket) => (
              <TicketCard key={ticket.id} ticket={ticket} />
            ))}
          </ul>
        </>
      ) : null}
    </main>
  );
}

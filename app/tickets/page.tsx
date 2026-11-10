import type { Metadata } from "next";
import Link from "next/link";

import { requireSignedIn } from "@/lib/access";
import { formatRand, formatWhen } from "@/lib/datetime";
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

function TicketCard({ ticket }: { ticket: Ticket }) {
  const { event } = ticket;
  // An event that has started, or been cancelled, no longer has a public page,
  // so the title is only a link while there is something to open.
  const openable = event.status === "published" && event.startsAt > new Date();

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
        {ticket.ticketType.name} &middot; {formatRand(ticket.ticketType.priceCents)}
      </p>
      <p className="ticket-code">
        <Link href={`/tickets/${ticket.code}`}>{ticket.code}</Link>
      </p>

      {ticket.status === "used" && ticket.checkedInAt ? (
        <p className="event-meta">
          Checked in {formatWhen(ticket.checkedInAt)}
        </p>
      ) : null}
    </li>
  );
}

export default async function MyTicketsPage() {
  const user = await requireSignedIn();
  const tickets = await listMyTickets(user);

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

      {tickets.length === 0 ? (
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

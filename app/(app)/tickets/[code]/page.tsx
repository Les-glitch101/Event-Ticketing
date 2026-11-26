import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { EmailSpamHint } from "@/components/email-hint";
import { TicketDownload } from "@/components/ticket-download";
import { requireAttendee } from "@/lib/access";
import { cancelTicketAction } from "@/lib/actions/tickets";
import { formatRand, formatWhen } from "@/lib/datetime";
import { ticketQrDataUrl } from "@/lib/qr";
import { findMyTicket } from "@/lib/tickets";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your ticket | Event Ticketing",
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

type PageProps = {
  params: Promise<{ code: string }>;
};

export default async function TicketPage({ params }: PageProps) {
  const { code } = await params;
  const user = await requireAttendee();

  // Scoped by attendee id inside the query, so another person's code is a 404
  // rather than a page that says "not yours".
  const ticket = await findMyTicket(user, code);
  if (!ticket) {
    notFound();
  }

  // Only a valid ticket for an event still to finish needs a scannable code.
  // A used one has already been through the door, a cancelled one would be
  // refused, and a finished event has no door left to open, so none of them
  // shows a QR image that invites an attempt.
  const past = ticket.event.endsAt < new Date();
  const qr =
    ticket.status === "valid" && !past
      ? await ticketQrDataUrl(ticket.code)
      : null;

  return (
    <main className="page">
      <p className="crumb">
        <Link href="/tickets">&larr; My tickets</Link>
      </p>

      <div className="panel-head">
        <div>
          <h1>{ticket.event.title}</h1>
          <p className="event-meta">
            {formatWhen(ticket.event.startsAt)} &middot; {ticket.event.venue}
          </p>
        </div>
        <span className={STATUS_CLASS[ticket.status] ?? "badge"}>
          {STATUS_LABEL[ticket.status] ?? ticket.status}
        </span>
      </div>

      <p className="event-meta">
        {ticket.ticketType.name} &middot; Paid{" "}
        {formatRand(ticket.pricePaidCents)}
        {ticket.discountCode ?
          ` with code ${ticket.discountCode.code}`
        : ticket.pricePaidCents < ticket.ticketType.priceCents
          ? ` (was ${formatRand(ticket.ticketType.priceCents)})`
          : ""}
      </p>

      {qr ? (
        <section className="ticket-pass">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qr}
            alt={`QR code for ticket ${ticket.code}`}
            width={240}
            height={240}
          />
          <p className="ticket-code">{ticket.code}</p>
          <TicketDownload
            card={{
              eventTitle: ticket.event.title,
              when: formatWhen(ticket.event.startsAt),
              venue: ticket.event.venue,
              location: ticket.event.location,
              typeName: ticket.ticketType.name,
              price: formatRand(ticket.pricePaidCents),
              attendeeName: user.name,
              code: ticket.code,
              qr,
            }}
          />
          <p className="hint">
            The door scans this once. Keep it to yourself: a screenshot of it is
            the ticket.
          </p>
        </section>
      ) : null}

      {ticket.status === "valid" && !past ? (
        <details className="details">
          <summary>Cancel this ticket</summary>
          <p className="hint">
            The seat goes back on sale and the code stops working. Cancellation
            closes 48 hours before the event starts.
          </p>
          <form action={cancelTicketAction}>
            <input type="hidden" name="ticketId" value={ticket.id} />
            <button className="btn btn-quiet btn-small" type="submit">
              Yes, cancel this ticket
            </button>
          </form>
        </details>
      ) : null}

      {ticket.status === "used" ? (
        <p className="notice">
          This ticket was already used
          {ticket.checkedInAt
            ? ` at ${formatWhen(ticket.checkedInAt)}`
            : ""}
          . The door will refuse a second scan.
        </p>
      ) : null}

      {ticket.status === "cancelled" ? (
        <p className="form-error" role="alert">
          This ticket was cancelled, so it has no working code. It will be
          refused at the door and the seat has gone back on sale.
        </p>
      ) : null}

      {past ? (
        <p className="notice">
          This event took place on {formatWhen(ticket.event.startsAt)} and has
          finished. The ticket stays here for your records.
        </p>
      ) : null}

      <EmailSpamHint />

      <dl className="facts">
        <div>
          <dt>Event starts</dt>
          <dd>{formatWhen(ticket.event.startsAt)}</dd>
        </div>
        <div>
          <dt>Event ends</dt>
          <dd>{formatWhen(ticket.event.endsAt)}</dd>
        </div>
        {ticket.event.location ? (
          <div>
            <dt>Location</dt>
            <dd>{ticket.event.location}</dd>
          </div>
        ) : null}
        <div>
          <dt>Issued</dt>
          <dd>{formatWhen(ticket.issuedAt)}</dd>
        </div>
        {ticket.payment ? (
          <div>
            <dt>Receipt</dt>
            <dd>
              <Link href={`/receipts/${ticket.payment.reference}`}>
                {ticket.payment.reference}
              </Link>
            </dd>
          </div>
        ) : null}
      </dl>
    </main>
  );
}

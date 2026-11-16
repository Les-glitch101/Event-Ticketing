import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { requireAttendee } from "@/lib/access";
import { findReceipt } from "@/lib/booking";
import { formatRand, formatWhen } from "@/lib/datetime";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Payment receipt | Event Ticketing",
};

type PageProps = {
  params: Promise<{ reference: string }>;
  searchParams: Promise<{ email?: string }>;
};

export default async function ReceiptPage({
  params,
  searchParams,
}: PageProps) {
  const { reference } = await params;
  const { email } = await searchParams;
  const user = await requireAttendee();

  const payment = await findReceipt(user, reference);
  if (!payment) {
    notFound();
  }
  if (payment.status !== "paid") {
    redirect(`/checkout/${encodeURIComponent(reference)}`);
  }

  const subtotalCents = payment.unitPriceCents * payment.quantity;
  const discountCents = subtotalCents - payment.totalCents;

  return (
    <main className="page">
      <p className="crumb">
        <Link href="/tickets">&larr; My tickets</Link>
      </p>

      <header className="hero">
        <p className="eyebrow">Receipt</p>
        <h1>Payment receipt</h1>
        <p className="lede">
          {payment.event.title} &middot; {formatWhen(payment.event.startsAt)}
        </p>
      </header>

      {email === "sent" ? (
        <p className="notice" role="status">
          The PDF tickets and a calendar invite are on their way to your account
          email.
        </p>
      ) : email === "preview" ? (
        <p className="notice" role="status">
          <strong>Development only.</strong> Email is not configured, so the
          ticket email was printed in the server terminal instead.
        </p>
      ) : email === "failed" ? (
        <p className="notice">
          The payment went through, but the email could not be sent. Use
          &ldquo;Email ticket again&rdquo; from My tickets.
        </p>
      ) : null}

      <section className="panel">
        <div className="panel-head">
          <h2>{formatRand(payment.totalCents)} paid</h2>
          <span className="badge badge-open">Paid</span>
        </div>

        <dl className="facts">
          <div>
            <dt>Payment reference</dt>
            <dd>
              <code>{payment.reference}</code>
            </dd>
          </div>
          <div>
            <dt>Paid</dt>
            <dd>{payment.paidAt ? formatWhen(payment.paidAt) : "Paid"}</dd>
          </div>
          <div>
            <dt>Card</dt>
            <dd>Test card ending {payment.cardLast4 ?? "4242"}</dd>
          </div>
          <div>
            <dt>Billed to</dt>
            <dd>{user.email}</dd>
          </div>
        </dl>

        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Unit</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  {payment.ticketType.name} &times; {payment.quantity}
                </td>
                <td className="num">{formatRand(payment.unitPriceCents)}</td>
                <td className="num">{formatRand(subtotalCents)}</td>
              </tr>
              {discountCents > 0 ? (
                <tr>
                  <td>
                    Discount
                    {payment.discountCode
                      ? ` ${payment.discountCode.code}`
                      : ""}
                  </td>
                  <td className="num" />
                  <td className="num">-{formatRand(discountCents)}</td>
                </tr>
              ) : null}
            </tbody>
            <tfoot>
              <tr>
                <th colSpan={2}>Total paid</th>
                <td className="num">{formatRand(payment.totalCents)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <p className="hint">
          Simulated payment: no money moved. This receipt is a record of the
          test transaction, and the reference identifies it.
        </p>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Your tickets</h2>
          <span className="tag">
            {payment.tickets.length}{" "}
            {payment.tickets.length === 1 ? "ticket" : "tickets"}
          </span>
        </div>
        <p>
          Open a ticket for its QR code. The door scans each one once, and each
          is also in My tickets.
        </p>
        <ul className="list-plain">
          {payment.tickets.map((ticket) => (
            <li key={ticket.id}>
              <Link href={`/tickets/${ticket.code}`}>{ticket.code}</Link>
            </li>
          ))}
        </ul>
        <div className="actions">
          <Link className="btn" href="/tickets">
            My tickets
          </Link>
          <Link
            className="btn btn-quiet"
            href={`/events/${payment.event.id}`}
          >
            Event page
          </Link>
        </div>
      </section>
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { EmailSpamHint } from "@/components/email-hint";
import { requireAttendee } from "@/lib/access";
import { findReceipt } from "@/lib/booking";
import { formatRand, formatWhen } from "@/lib/datetime";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Payment receipt | Event Ticketing",
};

type PageProps = {
  params: Promise<{ reference: string }>;
  searchParams: Promise<{ bank?: string; email?: string }>;
};

export default async function ReceiptPage({
  params,
  searchParams,
}: PageProps) {
  const { reference } = await params;
  const { bank, email } = await searchParams;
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
  const refundedCents = payment.refunds
    .filter((refund) => refund.status === "refunded")
    .reduce((total, refund) => total + refund.amountCents, 0);
  const netCents = payment.totalCents - refundedCents;
  const refundLabel =
    refundedCents === 0
      ? "Paid"
      : netCents === 0
        ? "Refunded"
        : "Partially refunded";
  const refundBadge =
    refundedCents === 0
      ? "badge badge-open"
      : netCents === 0
        ? "badge badge-cancelled"
        : "badge badge-draft";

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

      {email === "sent" ? <EmailSpamHint /> : null}

      {bank === "sent" ? (
        <p className="notice" role="status">
          A code is on its way to save these banking details. Confirm it in{" "}
          <Link href="/profile">your profile</Link>.
        </p>
      ) : bank === "preview" ? (
        <p className="notice" role="status">
          <strong>Development only.</strong> Email is not configured, so the
          code to save your banking details was printed in the server terminal.
        </p>
      ) : bank === "failed" ? (
        <p className="notice">
          The payment went through, but the code to save your banking details
          could not be sent. Add them again from{" "}
          <Link href="/profile">your profile</Link>.
        </p>
      ) : null}

      <section className="panel">
        <div className="panel-head">
          <h2>
            {refundedCents > 0
              ? `${formatRand(netCents)} net`
              : `${formatRand(payment.totalCents)} paid`}
          </h2>
          <span className={refundBadge}>{refundLabel}</span>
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
            <dt>{payment.bankName ? "Paid from" : "Card"}</dt>
            <dd>
              {payment.bankName
                ? `${payment.bankName} •••• ${payment.bankLast4 ?? ""}`
                : `Test card ending ${payment.cardLast4 ?? "4242"}`}
            </dd>
          </div>
          <div>
            <dt>Billed to</dt>
            <dd>{user.email}</dd>
          </div>
          {refundedCents > 0 ? (
            <div>
              <dt>Refunded</dt>
              <dd>{formatRand(refundedCents)}</dd>
            </div>
          ) : null}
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
              {refundedCents > 0 ? (
                <tr>
                  <td>Total paid</td>
                  <td className="num" />
                  <td className="num">{formatRand(payment.totalCents)}</td>
                </tr>
              ) : null}
              {refundedCents > 0 ? (
                <tr>
                  <td>Refunds</td>
                  <td className="num" />
                  <td className="num">-{formatRand(refundedCents)}</td>
                </tr>
              ) : null}
            </tbody>
            <tfoot>
              <tr>
                <th colSpan={2}>
                  {refundedCents > 0 ? "Net paid" : "Total paid"}
                </th>
                <td className="num">{formatRand(netCents)}</td>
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
          <h2>Refunds</h2>
          <span className="tag">
            {payment.refunds.length === 0
              ? "None"
              : `${payment.refunds.length} recorded`}
          </span>
        </div>
        {payment.refunds.length === 0 ? (
          <p>
            No refunds have been recorded on this payment. A paid ticket
            cancelled before the cut-off will show its refund here.
          </p>
        ) : (
          <>
            <p className="hint">
              Each line is a simulated refund or an explicit no-refund
              decision. The amounts are already taken off the net paid above.
            </p>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th scope="col">Reference</th>
                    <th scope="col">Ticket</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Recorded</th>
                    <th scope="col">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {payment.refunds.map((refund) => (
                    <tr key={refund.id}>
                      <td>
                        <code>{refund.reference}</code>
                      </td>
                      <td>
                        {refund.ticket ? (
                          <Link href={`/tickets/${refund.ticket.code}`}>
                            {refund.ticket.code}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="num">
                        {refund.status === "refunded"
                          ? `-${formatRand(refund.amountCents)}`
                          : "No refund"}
                      </td>
                      <td>{formatWhen(refund.createdAt)}</td>
                      <td>{refund.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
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

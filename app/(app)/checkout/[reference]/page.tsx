import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { PayButton } from "@/components/pay-button";
import { requireAttendee } from "@/lib/access";
import {
  payReservationAction,
  releaseReservationAction,
} from "@/lib/actions/tickets";
import {
  findCheckout,
  PAYMENT_HOLD_MINUTES,
} from "@/lib/booking";
import { formatRand, formatWhen } from "@/lib/datetime";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Checkout | Event Ticketing",
};

type PageProps = {
  params: Promise<{ reference: string }>;
  searchParams: Promise<{ problem?: string }>;
};

const STATUS_LABEL: Record<string, string> = {
  pending: "Awaiting payment",
  paid: "Paid",
  expired: "Hold expired",
  failed: "Payment failed",
  released: "Seats released",
};

const STATUS_CLASS: Record<string, string> = {
  pending: "badge badge-draft",
  paid: "badge badge-open",
  expired: "badge badge-cancelled",
  failed: "badge badge-cancelled",
  released: "badge badge-draft",
};

export default async function CheckoutPage({ params, searchParams }: PageProps) {
  const { reference } = await params;
  const { problem } = await searchParams;
  const user = await requireAttendee();

  const payment = await findCheckout(user, reference);
  if (!payment) {
    notFound();
  }
  if (payment.status === "paid") {
    redirect(`/receipts/${encodeURIComponent(reference)}`);
  }

  const open = payment.status === "pending";
  const subtotalCents = payment.unitPriceCents * payment.quantity;
  const discountCents = subtotalCents - payment.totalCents;

  return (
    <main className="page">
      <p className="crumb">
        <Link href={`/events/${payment.event.id}`}>
          &larr; {payment.event.title}
        </Link>
      </p>

      <div className="panel-head">
        <div>
          <p className="eyebrow">Simulated payment</p>
          <h1>Checkout</h1>
          <p className="event-meta">
            {payment.event.title} &middot; {formatWhen(payment.event.startsAt)}
          </p>
        </div>
        <span className={STATUS_CLASS[payment.status] ?? "badge"}>
          {STATUS_LABEL[payment.status] ?? payment.status}
        </span>
      </div>

      {problem ? (
        <p className="form-error" role="alert">
          {problem}
        </p>
      ) : null}

      {payment.status === "expired" ? (
        <p className="form-error" role="alert">
          These seats are no longer held. Nothing was charged. Start the booking
          again to choose seats at the current price.
        </p>
      ) : null}

      {payment.status === "failed" ? (
        <p className="form-error" role="alert">
          This payment did not go through and the seats were released. Nothing
          was charged.
        </p>
      ) : null}

      {payment.status === "released" ? (
        <p className="notice">
          You released these seats. Nothing was charged, and they are available
          to book again.
        </p>
      ) : null}

      <dl className="facts">
        <div>
          <dt>Payment reference</dt>
          <dd>
            <code>{payment.reference}</code>
          </dd>
        </div>
        <div>
          <dt>Attendee</dt>
          <dd>{user.name}</dd>
        </div>
        {open ? (
          <div>
            <dt>Seats held</dt>
            <dd>
              Until {formatWhen(payment.expiresAt)} ({PAYMENT_HOLD_MINUTES} min)
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Venue</dt>
          <dd>{payment.event.venue}</dd>
        </div>
      </dl>

      <section className="panel">
        <div className="panel-head">
          <h2>Order</h2>
          <span className="tag">Simulated gateway</span>
        </div>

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
                <th colSpan={2}>Total</th>
                <td className="num">{formatRand(payment.totalCents)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {open ? (
          <>
            <p className="hint">
              This is a sandbox payment. No card details are collected, no money
              moves, and only the test card&rsquo;s last four digits are stored
              on the payment record.
            </p>

            <dl className="facts">
              <div>
                <dt>Card</dt>
                <dd>4242 4242 4242 4242</dd>
              </div>
              <div>
                <dt>Expires</dt>
                <dd>12/30</dd>
              </div>
              <div>
                <dt>CVV</dt>
                <dd>123</dd>
              </div>
            </dl>

            <div className="actions">
              <form action={payReservationAction}>
                <input
                  type="hidden"
                  name="reference"
                  value={payment.reference}
                />
                <PayButton amountCents={payment.totalCents} />
              </form>
              <form action={releaseReservationAction}>
                <input
                  type="hidden"
                  name="reference"
                  value={payment.reference}
                />
                <button className="btn btn-quiet" type="submit">
                  Release seats now
                </button>
              </form>
              <Link className="btn btn-quiet" href={`/events/${payment.event.id}`}>
                Leave checkout
              </Link>
            </div>
            <p className="hint">
              Releasing the hold makes the seats available to others
              immediately. Nothing is charged.
            </p>
          </>
        ) : (
          <div className="actions">
            <Link className="btn" href={`/events/${payment.event.id}`}>
              Start the booking again
            </Link>
            <Link className="btn btn-quiet" href="/tickets">
              My tickets
            </Link>
          </div>
        )}
      </section>
    </main>
  );
}

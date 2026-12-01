import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireManager } from "@/lib/access";
import { savedBankAccount } from "@/lib/bank-accounts";
import { eventDashboard } from "@/lib/dashboard";
import { formatRand, formatWhen } from "@/lib/datetime";
import { payoutSummary } from "@/lib/payouts";
import { RuleError } from "@/lib/events";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dashboard | Event Ticketing",
};

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  published: "Published",
  cancelled: "Cancelled",
};

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function DashboardPage({ params }: PageProps) {
  const user = await requireManager();
  const { id } = await params;

  let data;
  try {
    data = await eventDashboard(user, id);
  } catch (error) {
    // BR-12: another organiser's event is not found rather than refused.
    if (error instanceof RuleError) {
      notFound();
    }
    throw error;
  }

  const {
    event,
    sold,
    checkedIn,
    remaining,
    revenueCents,
    refundedCents,
    cancelled,
    types,
  } = data;
  const checkedInPercent = sold === 0 ? 0 : Math.round((checkedIn / sold) * 100);

  // Sales close when the event starts, so that is the settlement point. The
  // account belongs to the organiser, whoever is reading the page.
  const payoutAccount = await savedBankAccount(event.organiserId);
  // Revenue already counts valid and used tickets only, so a refunded seat is
  // out of it; the payout takes the figure as it stands rather than subtracting
  // the refund again.
  const payout = payoutSummary({
    startsAt: event.startsAt,
    netRevenueCents: revenueCents,
    hasAccount: Boolean(payoutAccount),
  });
  const payoutLabel =
    payout.state === "released"
      ? "Released"
      : payout.state === "holding"
        ? "Holding"
        : "No account";
  const payoutBadge =
    payout.state === "released"
      ? "badge badge-open"
      : payout.state === "holding"
        ? "badge badge-draft"
        : "badge badge-cancelled";

  return (
    <main className="page">
      <p className="crumb">
        <Link
          href={
            user.role === "admin" ? "/admin" : `/organiser/events/${event.id}`
          }
        >
          {user.role === "admin" ? (
            <>&larr; All events</>
          ) : (
            <>&larr; {event.title}</>
          )}
        </Link>
      </p>

      <div className="panel-head">
        <div>
          <p className="eyebrow">Dashboard</p>
          <h1>{event.title}</h1>
          <p className="event-meta">
            {formatWhen(event.startsAt)} &middot; {event.venue}
          </p>
        </div>
        <span className={`badge badge-${event.status}`}>
          {STATUS_LABEL[event.status] ?? event.status}
        </span>
      </div>

      <section className="stat-grid">
        <div className="stat">
          <p className="stat-label">Tickets sold</p>
          <p className="stat-value">{sold}</p>
          <p className="stat-note">of {event.capacity} seats</p>
        </div>
        <div className="stat">
          <p className="stat-label">Checked in</p>
          <p className="stat-value">{checkedIn}</p>
          <p className="stat-note">
            {sold === 0 ? "nothing sold yet" : `${checkedInPercent}% of sold`}
          </p>
        </div>
        <div className="stat">
          <p className="stat-label">Seats remaining</p>
          <p className="stat-value">{remaining}</p>
          <p className="stat-note">
            {remaining === 0 ? "sold out" : "still on sale"}
          </p>
        </div>
        <div className="stat">
          <p className="stat-label">Revenue</p>
          <p className="stat-value">{formatRand(revenueCents)}</p>
          <p className="stat-note">
            {refundedCents > 0
              ? `valid and used tickets; ${formatRand(refundedCents)} refunded`
              : "valid and used tickets"}
          </p>
        </div>
      </section>

      {cancelled > 0 ? (
        <p className="hint">
          {cancelled} cancelled {cancelled === 1 ? "ticket is" : "tickets are"}{" "}
          left out of the sold count and the revenue above.
        </p>
      ) : null}

      <section className="panel">
        <h2>By ticket type</h2>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">Price</th>
                <th scope="col">Sold</th>
                <th scope="col">Checked in</th>
                <th scope="col">Seats left</th>
                <th scope="col">Revenue</th>
              </tr>
            </thead>
            <tbody>
              {types.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    No ticket types have been added to this event yet.
                  </td>
                </tr>
              ) : (
                types.map((type) => (
                  <tr key={type.id}>
                    <th scope="row">{type.name}</th>
                    <td>{formatRand(type.priceCents)}</td>
                    <td>
                      {type.sold} of {type.quantity}
                    </td>
                    <td>{type.checkedIn}</td>
                    <td>{type.left}</td>
                    <td>{formatRand(type.revenueCents)}</td>
                  </tr>
                ))
              )}
            </tbody>
            {types.length > 0 ? (
              <tfoot>
                <tr>
                  <th scope="row">All types</th>
                  <td />
                  <td>{sold}</td>
                  <td>{checkedIn}</td>
                  <td>{types.reduce((total, type) => total + type.left, 0)}</td>
                  <td>{formatRand(revenueCents)}</td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Payout</h2>
          <span className={payoutBadge}>{payoutLabel}</span>
        </div>

        {payout.state === "no_account" ? (
          <>
            <p>
              There is no payout account yet, so a settlement has nowhere to
              go. The organiser adds one in their profile; sales can carry on
              in the meantime.
            </p>
            <div className="actions">
              {user.role === "admin" ? null : (
                <Link className="btn" href="/profile/banking">
                  Add payout details
                </Link>
              )}
            </div>
          </>
        ) : payout.state === "holding" ? (
          <p>
            {formatRand(payout.amountCents)} is held until sales close at{" "}
            {formatWhen(event.startsAt)}, when it would be released to{" "}
            {payoutAccount
              ? `${payoutAccount.bankName} account ending ${payoutAccount.accountLast4}`
              : "your account"}. Refunds are already taken off.
          </p>
        ) : (
          <p>
            {formatRand(payout.amountCents)} was released to{" "}
            {payoutAccount
              ? `${payoutAccount.bankName} account ending ${payoutAccount.accountLast4}`
              : "your account"}{" "}
            when sales closed on {formatWhen(event.startsAt)}. Refunds are
            already taken off.
          </p>
        )}

        <p className="hint">
          Simulated settlement: the figures are what would move, and no money
          does.
        </p>
      </section>

      <section className="panel">
        <h2>Recent check-ins</h2>
        <p className="hint">
          The last twenty accepted scans, newest first. Refused scans are in the
          log on the door page but do not belong in this list.
        </p>
        {data.recent.length === 0 ? (
          <p>No tickets have been scanned in yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Attendee</th>
                  <th scope="col">Type</th>
                  <th scope="col">Scanned by</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((scan, index) => (
                  <tr key={`${scan.scannedAt.toISOString()}-${index}`}>
                    <td>{formatWhen(scan.scannedAt)}</td>
                    <td>{scan.attendeeName}</td>
                    <td>{scan.typeName}</td>
                    <td>{scan.scannerName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Running the event is the organiser's work; an admin reads the numbers
          and changes nothing here. */}
      {user.role === "admin" ? null : (
        <div className="actions">
          {event.status === "published" ? (
            <Link
              className="btn"
              href={`/organiser/events/${event.id}/checkin`}
            >
              Check-in
            </Link>
          ) : null}
          <Link
            className="btn btn-quiet"
            href={`/organiser/events/${event.id}`}
          >
            Manage event
          </Link>
        </div>
      )}
    </main>
  );
}

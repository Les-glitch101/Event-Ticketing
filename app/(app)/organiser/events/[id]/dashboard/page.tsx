import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireManager } from "@/lib/access";
import { eventDashboard } from "@/lib/dashboard";
import { formatRand, formatWhen } from "@/lib/datetime";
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

  return (
    <main className="page">
      <p className="crumb">
        <Link href={`/organiser/events/${event.id}`}>
          &larr; {event.title}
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

      <div className="actions">
        {event.status === "published" ? (
          <Link className="btn" href={`/organiser/events/${event.id}/checkin`}>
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
    </main>
  );
}

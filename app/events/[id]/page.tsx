import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { formatRand, formatWhen } from "@/lib/datetime";
import { findPublicEvent, soldByType } from "@/lib/events";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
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

export default async function EventPage({ params }: PageProps) {
  const { id } = await params;

  // US-07: the same gate the public list uses. A draft, a cancelled event or
  // one that has already started is not found, so a copied link shows nothing.
  const event = await findPublicEvent(id);
  if (!event) {
    notFound();
  }

  // Cancelled tickets return their seat, so only valid and used ones count.
  const sold = await soldByType(event.id);
  const soldTotal = [...sold.values()].reduce(
    (total, count) => total + count,
    0,
  );
  const remaining = Math.max(event.capacity - soldTotal, 0);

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

      <section className="panel">
        <h2>Ticket types</h2>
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
              {event.ticketTypes.map((type) => {
                const typeLeft = type.quantity - (sold.get(type.id) ?? 0);

                return (
                  <tr key={type.id}>
                    <td>{type.name}</td>
                    <td className="num">{formatRand(type.priceCents)}</td>
                    <td className={typeLeft > 0 ? "num" : "num seats-none"}>
                      {typeLeft > 0 ? typeLeft : "Sold out"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

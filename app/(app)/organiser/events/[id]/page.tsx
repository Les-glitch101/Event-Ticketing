import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { TicketTypeForm } from "@/components/ticket-type-form";
import { requireOrganiser } from "@/lib/access";
import {
  addTicketTypeAction,
  cancelEventAction,
  publishEventAction,
  removeTicketTypeAction,
  updateTicketTypeAction,
} from "@/lib/actions/events";
import { formatRand, formatWhen } from "@/lib/datetime";
import { savedBankAccount } from "@/lib/bank-accounts";
import { findOwnedEvent, publishBlockers, soldByType } from "@/lib/events";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Manage event | Event Ticketing",
};

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  published: "Published",
  cancelled: "Cancelled",
};

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ problem?: string; warning?: string }>;
};

export default async function ManageEventPage({
  params,
  searchParams,
}: PageProps) {
  const user = await requireOrganiser();
  const { id } = await params;
  const { problem, warning } = await searchParams;

  // BR-12: a scoped lookup, so another organiser's event is simply not found
  // rather than found and then refused.
  const event = await findOwnedEvent(user, id);
  if (!event) {
    notFound();
  }

  const sold = await soldByType(event.id);
  const allocated = event.ticketTypes.reduce(
    (total, type) => total + type.quantity,
    0,
  );
  const soldTotal = [...sold.values()].reduce((total, count) => total + count, 0);
  const blockers = publishBlockers(event);
  const payout = await savedBankAccount(event.organiserId);
  const canEdit = event.status !== "cancelled";

  return (
    <main className="page">
      <p className="crumb">
        <Link href="/organiser">&larr; My events</Link>
      </p>

      <div className="panel-head">
        <div>
          <h1>{event.title}</h1>
          <p className="event-meta">
            {formatWhen(event.startsAt)} &middot; {event.venue}
            {event.location ? <> &middot; {event.location}</> : null}
          </p>
        </div>
        <span className={`badge badge-${event.status}`}>
          {STATUS_LABEL[event.status] ?? event.status}
        </span>
      </div>

      {event.description ? <p className="lede">{event.description}</p> : null}

      <p className="event-meta">
        Capacity {event.capacity} &middot; {allocated} allocated to ticket types
        &middot; {soldTotal} sold
      </p>

      {problem ? (
        <p className="form-error" role="alert">
          {problem}
        </p>
      ) : null}

      {/* Shown after a successful publish, because a duplicate listing is worth
          saying out loud but is not grounds for refusing the publish. */}
      {warning ? (
        <p className="notice" role="status">
          {warning}
        </p>
      ) : null}

      {event.status === "published" ? (
        <p className="notice">
          This event is live. Attendees see it on the events list, and the
          tickets already issued stay valid until it is cancelled.
        </p>
      ) : null}

      {payout || user.role !== "organiser" ? null : (
        <p className="notice">
          No payout account yet. Add your banking details in{" "}
          <Link href="/profile/banking">your profile</Link> before the event so a
          settlement has somewhere to go.
        </p>
      )}

      <div className="actions">
        {canEdit ? (
          <Link
            className="btn btn-quiet"
            href={`/organiser/events/${event.id}/edit`}
          >
            Edit details
          </Link>
        ) : null}

        <Link
          className="btn btn-quiet"
          href={`/organiser/events/${event.id}/dashboard`}
        >
          Dashboard
        </Link>

        <Link
          className="btn btn-quiet"
          href={`/organiser/events/${event.id}/discounts`}
        >
          Discount codes
        </Link>

        {/* Once the event has ended there is no door to work, so the link is
            not offered. The check-in page itself refuses as well. */}
        {event.status === "published" && event.endsAt >= new Date() ? (
          <Link
            className="btn"
            href={`/organiser/events/${event.id}/checkin`}
          >
            Check-in
          </Link>
        ) : null}

        {event.status === "draft" ? (
          <form action={publishEventAction}>
            <input type="hidden" name="eventId" value={event.id} />
            <button className="btn" type="submit" disabled={blockers.length > 0}>
              Publish event
            </button>
          </form>
        ) : null}
      </div>

      {event.status === "draft" && blockers.length > 0 ? (
        <div className="panel">
          <h2>Before this can be published</h2>
          <ul className="list-plain">
            {blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <section className="panel">
        <div className="panel-head">
          <h2>Ticket types</h2>
          <span className="tag">
            {allocated} of {event.capacity} seats allocated
          </span>
        </div>
        <p className="hint">
          The quantities cannot add up to more than the capacity, and two types
          cannot share a name. Leave headroom if you plan to release more later.
        </p>

        {event.ticketTypes.length === 0 ? (
          <p className="empty">
            No ticket types yet. An event needs at least one before it can be
            published.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th className="num">Price</th>
                  <th className="num">Seats</th>
                  <th className="num">Sold</th>
                  <th className="num">Left</th>
                </tr>
              </thead>
              <tbody>
                {event.ticketTypes.map((type) => {
                  const typeSold = sold.get(type.id) ?? 0;

                  return (
                    <tr key={type.id}>
                      <td>
                        {type.name}
                        {canEdit ? (
                          <details className="details">
                            <summary>Edit</summary>
                            <TicketTypeForm
                              action={updateTicketTypeAction}
                              eventId={event.id}
                              typeId={type.id}
                              initial={{
                                name: type.name,
                                price: (type.priceCents / 100).toFixed(2),
                                quantity: String(type.quantity),
                                requiresStudentVerification:
                                  type.requiresStudentVerification,
                              }}
                              submitLabel="Save changes"
                              pendingLabel="Saving..."
                            />
                            <form action={removeTicketTypeAction}>
                              <input
                                type="hidden"
                                name="eventId"
                                value={event.id}
                              />
                              <input
                                type="hidden"
                                name="typeId"
                                value={type.id}
                              />
                              <button
                                className="btn btn-quiet btn-small"
                                type="submit"
                              >
                                Remove this type
                              </button>
                            </form>
                          </details>
                        ) : null}
                      </td>
                      <td className="num">{formatRand(type.priceCents)}</td>
                      <td className="num">{type.quantity}</td>
                      <td className="num">{typeSold}</td>
                      <td className="num">{type.quantity - typeSold}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {canEdit ? (
        <section className="panel">
          <h2>Add a ticket type</h2>
          <TicketTypeForm
            key={`add-${event.ticketTypes.length}`}
            action={addTicketTypeAction}
            eventId={event.id}
            submitLabel="Add ticket type"
            pendingLabel="Adding..."
          />
        </section>
      ) : null}

      {canEdit ? (
        <details className="danger-zone">
          <summary>Cancel this event</summary>
          <p>
            Sales stop, it leaves the public list, and its valid tickets are
            marked cancelled so they are refused at the door. Nothing is
            deleted: the tickets keep pointing at the event, which is what the
            history is for.
          </p>
          <form action={cancelEventAction}>
            <input type="hidden" name="eventId" value={event.id} />
            <button className="btn btn-danger" type="submit">
              Yes, cancel this event
            </button>
          </form>
        </details>
      ) : (
        <div className="panel">
          <h2>Cancelled</h2>
          <p>
            This event was cancelled. Its tickets no longer work at the door and
            it no longer appears on the public list.
          </p>
        </div>
      )}
    </main>
  );
}

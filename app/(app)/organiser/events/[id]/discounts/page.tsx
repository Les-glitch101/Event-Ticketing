import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DiscountCodeForm } from "@/components/discount-code-form";
import { requireOrganiser } from "@/lib/access";
import {
  createDiscountCodeAction,
  setDiscountActiveAction,
} from "@/lib/actions/discounts";
import { formatRand, formatWhen } from "@/lib/datetime";
import { discountStatus, listDiscountCodes } from "@/lib/discounts";
import { findOwnedEvent } from "@/lib/events";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Discount codes | Event Ticketing",
};

const STATUS_LABEL: Record<string, string> = {
  active: "Active",
  off: "Off",
  expired: "Expired",
  used_up: "Used up",
};

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ problem?: string }>;
};

export default async function DiscountsPage({
  params,
  searchParams,
}: PageProps) {
  const user = await requireOrganiser();
  const { id } = await params;
  const { problem } = await searchParams;

  const event = await findOwnedEvent(user, id);
  if (!event) {
    notFound();
  }

  const codes = await listDiscountCodes(event.id);
  const canEdit = event.status !== "cancelled";

  return (
    <main className="page">
      <p className="crumb">
        <Link href={`/organiser/events/${event.id}`}>
          &larr; Back to {event.title}
        </Link>
      </p>

      <h1>Discount codes</h1>
      <p className="lede">
        Codes for {event.title}. They are stored against this event and can be
        switched off at any time. An attendee types one on the booking form, and
        it comes off every seat in that booking. A booking counts as one use of a
        limited code, however many seats it has.
      </p>

      {problem ? (
        <p className="form-error" role="alert">
          {problem}
        </p>
      ) : null}

      <section className="panel">
        <h2>Create a code</h2>
        {canEdit ? (
          <DiscountCodeForm
            action={createDiscountCodeAction}
            eventId={event.id}
          />
        ) : (
          <p className="notice">
            This event is cancelled, so it cannot take new codes.
          </p>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Codes on this event</h2>
          <span className="tag">{codes.length} total</span>
        </div>

        {codes.length === 0 ? (
          <p className="empty">No discount codes yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Code</th>
                  <th className="num">Discount</th>
                  <th className="num">Bookings</th>
                  <th>Expires</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {codes.map((code) => {
                  const status = discountStatus(code);

                  return (
                    <tr key={code.id}>
                      <td>
                        <code>{code.code}</code>
                      </td>
                      <td className="num">
                        {code.kind === "percent"
                          ? `${code.value}%`
                          : formatRand(code.value)}
                      </td>
                      <td className="num">
                        {code.maxUses === null
                          ? `${code.usedCount} / unlimited`
                          : `${code.usedCount} / ${code.maxUses}`}
                      </td>
                      <td>
                        {code.expiresAt
                          ? formatWhen(code.expiresAt)
                          : "No expiry"}
                      </td>
                      <td>{STATUS_LABEL[status] ?? status}</td>
                      <td>
                        {canEdit ? (
                          <form action={setDiscountActiveAction}>
                            <input
                              type="hidden"
                              name="eventId"
                              value={event.id}
                            />
                            <input
                              type="hidden"
                              name="codeId"
                              value={code.id}
                            />
                            <input
                              type="hidden"
                              name="active"
                              value={code.isActive ? "0" : "1"}
                            />
                            <button
                              className="btn btn-quiet btn-small"
                              type="submit"
                            >
                              {code.isActive ? "Turn off" : "Turn on"}
                            </button>
                          </form>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

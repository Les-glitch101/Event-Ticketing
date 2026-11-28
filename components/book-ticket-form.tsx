"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import type { BookingState } from "@/lib/booking-types";
import { formatRand } from "@/lib/datetime";

type Option = {
  id: string;
  name: string;
  priceCents: number;
  requiresStudentVerification: boolean;
  left: number;
};

type Props = {
  action: (state: BookingState, formData: FormData) => Promise<BookingState>;
  eventId: string;
  types: Option[];
  max: number;
  studentVerified: boolean;
};

export function BookTicketForm({
  action,
  eventId,
  types,
  max,
  studentVerified,
}: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const available = types.filter((type) => type.left > 0);
  const [selectedId, setSelectedId] = useState(
    state.fields?.ticketTypeId ?? available[0]?.id ?? "",
  );
  const [quantity, setQuantity] = useState(() => {
    const parsed = Number(state.fields?.quantity ?? 1);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
  });

  const selected =
    available.find((type) => type.id === selectedId) ?? available[0];

  // The limit belongs to the type that is chosen, not to whichever type happens
  // to be first: a Standard ticket with 79 left can still only sell 2 Student
  // seats if that is all Student has.
  const limit = Math.min(max, Math.max(selected?.left ?? 1, 1));
  const value = Math.min(quantity, limit);
  const needsStudentVerification = Boolean(
    selected?.requiresStudentVerification && !studentVerified,
  );

  function changeType(id: string) {
    setSelectedId(id);
    const next = available.find((type) => type.id === id);
    const nextLimit = Math.min(max, Math.max(next?.left ?? 1, 1));
    setQuantity((current) => Math.min(current, nextLimit));
  }

  return (
    <form action={formAction} className="form">
      <input type="hidden" name="eventId" value={eventId} />

      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}

      <div className="field-row two">
        <div className="field">
          <label htmlFor="ticketTypeId">Ticket type</label>
          <select
            id="ticketTypeId"
            name="ticketTypeId"
            value={selected?.id ?? ""}
            onChange={(event) => changeType(event.target.value)}
            required
          >
            {types.map((type) => (
              <option key={type.id} value={type.id} disabled={type.left === 0}>
                {type.name} {formatRand(type.priceCents)}
                {type.left === 0 ? " (sold out)" : ` (${type.left} left)`}
              </option>
            ))}
          </select>
          {state.fieldErrors?.ticketTypeId ? (
            <p className="field-error">{state.fieldErrors.ticketTypeId}</p>
          ) : null}
        </div>

        <div className="field">
          <label htmlFor="quantity">Tickets</label>
          <select
            id="quantity"
            name="quantity"
            value={String(value)}
            onChange={(event) => setQuantity(Number(event.target.value))}
            required
          >
            {Array.from({ length: limit }, (_, index) => index + 1).map(
              (count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ),
            )}
          </select>
          <p className="hint">
            Up to {max} per booking, all of the same type.
          </p>
          {state.fieldErrors?.quantity ? (
            <p className="field-error">{state.fieldErrors.quantity}</p>
          ) : null}
        </div>
      </div>

      {selected?.requiresStudentVerification ? (
        <p
          className={needsStudentVerification ? "field-error" : "hint"}
          role={needsStudentVerification ? "alert" : undefined}
        >
          {needsStudentVerification ? (
            <>
              A Student ticket needs a student card and a confirmed student
              email approved by an admin.{" "}
              <Link href="/profile/student">Complete verification in Profile</Link>{" "}
              before booking.
            </>
          ) : (
            "Your student verification is approved for this ticket."
          )}
        </p>
      ) : null}

      <div className="field">
        <label htmlFor="discountCode">Discount code</label>
        <input
          id="discountCode"
          name="discountCode"
          type="text"
          placeholder="Optional"
          autoCapitalize="characters"
          defaultValue={state.fields?.discountCode ?? ""}
          aria-invalid={state.fieldErrors?.discountCode ? true : undefined}
        />
        <p className="hint">
          One code per booking, applied to every ticket. One booking uses the
          code once, however many seats it buys.
        </p>
        {state.fieldErrors?.discountCode ? (
          <p className="field-error">{state.fieldErrors.discountCode}</p>
        ) : null}
      </div>

      <div>
        <button
          className="btn"
          type="submit"
          disabled={pending || needsStudentVerification}
        >
          {pending ? "Reserving seats..." : "Continue to payment"}
        </button>
        <p className="hint">
          The next step is a simulated card payment. No money moves, and the
          seats are held for 15 minutes while you pay.
        </p>
      </div>
    </form>
  );
}

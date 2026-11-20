"use client";

import { useActionState } from "react";

import type { TicketTypeState } from "@/lib/event-types";

type Props = {
  action: (state: TicketTypeState, formData: FormData) => Promise<TicketTypeState>;
  eventId: string;
  typeId?: string;
  initial?: NonNullable<TicketTypeState["fields"]>;
  submitLabel: string;
  pendingLabel: string;
};

export function TicketTypeForm({
  action,
  eventId,
  typeId,
  initial,
  submitLabel,
  pendingLabel,
}: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const values = state.fields ?? initial ?? {};

  function invalid(name: keyof NonNullable<TicketTypeState["fields"]>) {
    return state.fieldErrors?.[name] ? true : undefined;
  }

  function errorFor(name: keyof NonNullable<TicketTypeState["fields"]>) {
    const message = state.fieldErrors?.[name];
    return message ? <p className="field-error">{message}</p> : null;
  }

  return (
    <form action={formAction} className="form" noValidate>
      <input type="hidden" name="eventId" value={eventId} />
      {typeId ? <input type="hidden" name="typeId" value={typeId} /> : null}

      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}

      {state.saved ? <p className="notice">Saved.</p> : null}

      <div className="field-row two">
        <div className="field">
          <label htmlFor={`name-${typeId ?? "new"}`}>Name</label>
          <input
            id={`name-${typeId ?? "new"}`}
            name="name"
            type="text"
            defaultValue={values.name ?? ""}
            placeholder="Standard"
            aria-invalid={invalid("name")}
            required
          />
          {errorFor("name")}
        </div>

        <div className="field">
          <label htmlFor={`price-${typeId ?? "new"}`}>Price in rand</label>
          <input
            id={`price-${typeId ?? "new"}`}
            name="price"
            type="text"
            inputMode="decimal"
            defaultValue={values.price ?? ""}
            placeholder="120.00"
            aria-describedby={`price-hint-${typeId ?? "new"}`}
            aria-invalid={invalid("price")}
            required
          />
          <p className="hint" id={`price-hint-${typeId ?? "new"}`}>
            Rand and cents, or 0 for a free ticket.
          </p>
          {errorFor("price")}
        </div>
      </div>

      <div className="field">
        <label htmlFor={`quantity-${typeId ?? "new"}`}>Seats</label>
        <input
          id={`quantity-${typeId ?? "new"}`}
          name="quantity"
          type="number"
          min={1}
          max={1000}
          step={1}
          inputMode="numeric"
          defaultValue={values.quantity ?? ""}
          aria-describedby={`quantity-hint-${typeId ?? "new"}`}
          aria-invalid={invalid("quantity")}
          required
        />
        <p className="hint" id={`quantity-hint-${typeId ?? "new"}`}>
          Seats set aside for this type. All the types together cannot exceed
          the capacity.
        </p>
        {errorFor("quantity")}
      </div>

      <div className="field">
        <label
          className="checkbox-label"
          htmlFor={`student-${typeId ?? "new"}`}
        >
          <input
            id={`student-${typeId ?? "new"}`}
            name="requiresStudentVerification"
            type="checkbox"
            defaultChecked={values.requiresStudentVerification ?? false}
          />
          Requires student verification
        </label>
        <p className="hint">
          Buyers must submit a student card photo, confirm a student email and
          be approved by an admin before they can reserve this type. Use
          this for Student-priced tickets.
        </p>
      </div>

      <div>
        <button className="btn" type="submit" disabled={pending}>
          {pending ? pendingLabel : submitLabel}
        </button>
      </div>
    </form>
  );
}

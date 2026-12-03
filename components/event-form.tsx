"use client";

import { useActionState } from "react";

import type { EventState } from "@/lib/event-types";

type Props = {
  action: (state: EventState, formData: FormData) => Promise<EventState>;
  eventId?: string;
  initial?: NonNullable<EventState["fields"]>;
  submitLabel: string;
  pendingLabel: string;
};

export function EventForm({
  action,
  eventId,
  initial,
  submitLabel,
  pendingLabel,
}: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const values = state.fields ?? initial ?? {};
  function invalid(name: keyof NonNullable<EventState["fields"]>) {
    return state.fieldErrors?.[name] ? true : undefined;
  }

  function errorFor(name: keyof NonNullable<EventState["fields"]>) {
    const message = state.fieldErrors?.[name];
    return message ? <p className="field-error">{message}</p> : null;
  }

  return (
    <form action={formAction} className="form" noValidate>
      {eventId ? (
        <input type="hidden" name="eventId" value={eventId} />
      ) : null}

      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}

      <div className="field">
        <label htmlFor="title">Event name</label>
        <input
          id="title"
          name="title"
          type="text"
          defaultValue={values.title ?? ""}
          aria-invalid={invalid("title")}
          required
        />
        {errorFor("title")}
      </div>

      <div className="field">
        <label htmlFor="venue">Venue</label>
        <input
          id="venue"
          name="venue"
          type="text"
          defaultValue={values.venue ?? ""}
          aria-invalid={invalid("venue")}
          required
        />
        {errorFor("venue")}
      </div>

      <div className="field">
        <label htmlFor="location">Location</label>
        <input
          id="location"
          name="location"
          type="text"
          defaultValue={values.location ?? ""}
          aria-describedby="location-hint"
          aria-invalid={invalid("location")}
          required
        />
        <p className="hint" id="location-hint">
          Required. Street address and suburb, so people know exactly where to
          go.
        </p>
        {errorFor("location")}
      </div>

      <div className="field-row two">
        <div className="field">
          <label htmlFor="startsAt">Doors open</label>
          <input
            id="startsAt"
            name="startsAt"
            type="datetime-local"
            defaultValue={values.startsAt ?? ""}
            aria-describedby="startsAt-hint"
            aria-invalid={invalid("startsAt")}
            required
          />
          <p className="hint" id="startsAt-hint">
            Johannesburg time, regardless of where the server runs.
          </p>
          {errorFor("startsAt")}
        </div>

        <div className="field">
          <label htmlFor="endsAt">Ends</label>
          <input
            id="endsAt"
            name="endsAt"
            type="datetime-local"
            defaultValue={values.endsAt ?? ""}
            aria-invalid={invalid("endsAt")}
            required
          />
          {errorFor("endsAt")}
        </div>
      </div>

      <div className="field">
        <label htmlFor="capacity">Capacity</label>
        <input
          id="capacity"
          name="capacity"
          type="number"
          min={1}
          max={1000}
          step={1}
          inputMode="numeric"
          defaultValue={values.capacity ?? ""}
          aria-describedby="capacity-hint"
          aria-invalid={invalid("capacity")}
          required
        />
        <p className="hint" id="capacity-hint">
          Total seats for the whole event, 1 to 1000. The quantities on the
          ticket types cannot add up to more than this.
        </p>
        {errorFor("capacity")}
      </div>

      <div className="field">
        <label htmlFor="description">Description</label>
        <textarea
          id="description"
          name="description"
          rows={4}
          defaultValue={values.description ?? ""}
          aria-invalid={invalid("description")}
        />
        <p className="hint">
          Optional. What the night actually is, in a sentence or two.
        </p>
        {errorFor("description")}
      </div>

      <div>
        <button className="btn" type="submit" disabled={pending}>
          {pending ? pendingLabel : submitLabel}
        </button>
      </div>
    </form>
  );
}

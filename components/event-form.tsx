"use client";

import { useActionState, useRef, useState } from "react";

import type { EventState } from "@/lib/event-types";

type Props = {
  action: (state: EventState, formData: FormData) => Promise<EventState>;
  eventId?: string;
  initial?: NonNullable<EventState["fields"]>;
  submitLabel: string;
  pendingLabel: string;
};

type Lookup = { message: string; error: boolean };

export function EventForm({
  action,
  eventId,
  initial,
  submitLabel,
  pendingLabel,
}: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const values = state.fields ?? initial ?? {};
  const venueRef = useRef<HTMLInputElement>(null);
  const locationRef = useRef<HTMLInputElement>(null);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [finding, setFinding] = useState(false);

  function fillAddress(address: string) {
    if (locationRef.current) {
      locationRef.current.value = address;
    }
    setSuggestions([]);
    setLookup({
      message: "Address filled in. Change it if it is not quite right.",
      error: false,
    });
  }

  function invalid(name: keyof NonNullable<EventState["fields"]>) {
    return state.fieldErrors?.[name] ? true : undefined;
  }

  function errorFor(name: keyof NonNullable<EventState["fields"]>) {
    const message = state.fieldErrors?.[name];
    return message ? <p className="field-error">{message}</p> : null;
  }

  // The venue is the only thing an organiser reliably has, so it is the search
  // term. The address lands in a normal input they can still edit: the lookup is
  // a shortcut, never the source of truth.
  async function findAddress() {
    const venue = venueRef.current?.value.trim() ?? "";
    if (venue.length < 3) {
      setLookup({
        message: "Type the venue name first, then find its address.",
        error: true,
      });
      return;
    }

    setFinding(true);
    setLookup(null);
    setSuggestions([]);
    try {
      const response = await fetch(
        `/api/places?q=${encodeURIComponent(venue)}`,
      );
      // A refusal carries its own sentence, so a signed-out organiser is told to
      // sign in again rather than that the search is broken.
      const result = (await response.json().catch(() => null)) as {
        addresses?: string[];
        error?: string;
      } | null;
      if (!response.ok) {
        // The status travels with the sentence, so a refused lookup reads as a
        // refusal instead of as an empty result.
        setLookup({
          message: `${result?.error ?? "The address search is unavailable."} (HTTP ${response.status})`,
          error: true,
        });
        return;
      }
      if (!result) {
        setLookup({
          message: `The address search sent back something unreadable (HTTP ${response.status}). Reload the page and try again.`,
          error: true,
        });
        return;
      }

      const addresses = result.addresses ?? [];
      if (addresses.length === 0) {
        setLookup({
          message:
            "OpenStreetMap has no street address under that name. Add the suburb or the street to the venue, or type the address above.",
          error: false,
        });
        return;
      }
      if (addresses.length === 1) {
        fillAddress(addresses[0]);
        return;
      }
      // Several real places share the name. The organiser picks rather than
      // having one guess typed into the field.
      setSuggestions(addresses);
      setLookup({
        message: `${addresses.length} possible addresses. Choose the one that matches.`,
        error: false,
      });
    } catch {
      setLookup({
        message:
          "The browser could not reach the address search. Check the connection, or type the street address above.",
        error: true,
      });
    } finally {
      setFinding(false);
    }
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
          ref={venueRef}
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
          ref={locationRef}
          name="location"
          type="text"
          defaultValue={values.location ?? ""}
          aria-describedby="location-hint"
          aria-invalid={invalid("location")}
          required
        />
        <p className="hint" id="location-hint">
          Required. Street address and suburb, so people know exactly where to
          go. Type it, or use Find address to fill it in from the venue name.
        </p>
        <button
          className="btn btn-quiet btn-small"
          type="button"
          onClick={findAddress}
          disabled={finding}
        >
          {finding ? "Searching..." : "Find address from venue"}
        </button>
        {lookup ? (
          <p
            className={lookup.error ? "field-error" : "hint"}
            role="status"
          >
            {lookup.message}
          </p>
        ) : null}
        {suggestions.length > 0 ? (
          <ul className="address-options">
            {suggestions.map((option) => (
              <li key={option}>
                <button
                  className="btn btn-quiet btn-small"
                  type="button"
                  onClick={() => fillAddress(option)}
                >
                  {option}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {errorFor("location")}
        <p className="hint">
          Address search uses{" "}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            OpenStreetMap
          </a>{" "}
          data.
        </p>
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

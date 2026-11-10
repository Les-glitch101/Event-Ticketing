"use client";

import { useActionState } from "react";

import type { CheckInState } from "@/lib/checkin-types";

type Props = {
  action: (state: CheckInState, formData: FormData) => Promise<CheckInState>;
  eventId: string;
};

const ACCEPTED = "scan-result scan-accepted";

export function CheckInForm({ action, eventId }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const result = state.result;
  const accepted = result?.result === "accepted";

  return (
    <div>
      <form action={formAction} className="form">
        <input type="hidden" name="eventId" value={eventId} />

        {state.error ? (
          <p className="form-error" role="alert">
            {state.error}
          </p>
        ) : null}

        <div className="field">
          <label htmlFor="code">Ticket code</label>
          <input
            id="code"
            name="code"
            type="text"
            className="scan-input"
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            autoFocus
            required
          />
          <p className="hint">
            Dashes, spaces and case do not matter, so a code can be typed as it
            is read out.
          </p>
        </div>

        <div>
          <button className="btn" type="submit" disabled={pending}>
            {pending ? "Checking..." : "Check in"}
          </button>
        </div>
      </form>

      {result ? (
        <div className={accepted ? ACCEPTED : "scan-result scan-refused"}>
          <p className="scan-verdict">
            {accepted ? "Admitted" : refusalLabel(result.result)}
          </p>
          <p>{result.message}</p>
          {result.ticket ? (
            <p className="hint">
              {result.ticket.attendeeName} &middot; {result.ticket.typeName}{" "}
              &middot; {result.ticket.code}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function refusalLabel(result: string) {
  switch (result) {
    case "already_used":
      return "Already used";
    case "cancelled":
      return "Cancelled ticket";
    case "wrong_event":
      return "Wrong event";
    case "outside_window":
      return "Scanning closed";
    default:
      return "Unknown code";
  }
}

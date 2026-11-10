"use client";

import { useActionState, useRef } from "react";

import { CheckInScanner } from "@/components/checkin-scanner";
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
  const formRef = useRef<HTMLFormElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  // A scanned code goes through the same form and the same server action, so
  // there is one place where a ticket is admitted and one set of refusals.
  function submitScanned(code: string) {
    const input = codeRef.current;
    if (!input) {
      return;
    }
    input.value = code;
    formRef.current?.requestSubmit();
  }

  return (
    <div>
      <form ref={formRef} action={formAction} className="form">
        <input type="hidden" name="eventId" value={eventId} />

        {state.error ? (
          <p className="form-error" role="alert">
            {state.error}
          </p>
        ) : null}

        <div className="field">
          <label htmlFor="code">Ticket code</label>
          <input
            ref={codeRef}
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

        <CheckInScanner disabled={pending} onCode={submitScanned} />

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

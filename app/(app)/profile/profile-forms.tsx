"use client";

import { useActionState } from "react";

import { updatePhoneAction } from "@/lib/actions/profile";
import type { ProfileState } from "@/lib/profile-types";

const initialState: ProfileState = {};

export function UpdatePhoneForm({ currentPhone }: { currentPhone: string | null }) {
  const [state, formAction, pending] = useActionState(
    updatePhoneAction,
    initialState,
  );

  return (
    <form action={formAction} className="form" noValidate>
      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}

      <div className="field">
        <label htmlFor="phone">Cell number</label>
        <input
          id="phone"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="082 123 4567"
          defaultValue={state.fields?.phone ?? currentPhone ?? ""}
          aria-invalid={state.fieldErrors?.phone ? true : undefined}
          required
        />
        <p className="hint">
          Changing it sends a new code, because the new number has not been
          confirmed yet.
        </p>
        {state.fieldErrors?.phone ? (
          <p className="field-error">{state.fieldErrors.phone}</p>
        ) : null}
      </div>

      <button className="btn" type="submit" disabled={pending}>
        {pending ? "Saving..." : "Save and send a code"}
      </button>
    </form>
  );
}

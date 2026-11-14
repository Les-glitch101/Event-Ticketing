"use client";

import { useActionState } from "react";

import { requestResetAction } from "@/lib/actions/password-reset";
import type { ResetState } from "@/lib/password-reset-types";

const initialState: ResetState = {};

export function ForgotPasswordForm() {
  const [state, formAction, pending] = useActionState(
    requestResetAction,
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
        <label htmlFor="email">Email</label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={state.fields?.email ?? ""}
          aria-invalid={state.fieldErrors?.email ? true : undefined}
          required
        />
        {state.fieldErrors?.email ? (
          <p className="field-error">{state.fieldErrors.email}</p>
        ) : null}
      </div>

      <button className="btn" type="submit" disabled={pending}>
        {pending ? "Sending..." : "Send reset code"}
      </button>
    </form>
  );
}

"use client";

import { useActionState } from "react";

import { PasswordInput } from "@/components/password-input";
import { resetPasswordAction } from "@/lib/actions/password-reset";
import type { ResetState } from "@/lib/password-reset-types";

const initialState: ResetState = {};

export function ResetPasswordForm({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState(
    resetPasswordAction,
    initialState,
  );

  return (
    <form action={formAction} className="form" noValidate>
      <input type="hidden" name="email" value={email} />

      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}

      <div className="field">
        <label htmlFor="code">6-digit code</label>
        <input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          placeholder="123456"
          aria-invalid={state.fieldErrors?.code ? true : undefined}
          required
        />
        {state.fieldErrors?.code ? (
          <p className="field-error">{state.fieldErrors.code}</p>
        ) : null}
      </div>

      <div className="field">
        <label htmlFor="password">New password</label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          describedBy="reset-password-hint"
          invalid={Boolean(state.fieldErrors?.password)}
        />
        <p className="hint" id="reset-password-hint">
          At least 10 characters, with a letter and a number.
        </p>
        {state.fieldErrors?.password ? (
          <p className="field-error">{state.fieldErrors.password}</p>
        ) : null}
      </div>

      <div className="field">
        <label htmlFor="confirm">Repeat new password</label>
        <PasswordInput
          id="confirm"
          name="confirm"
          autoComplete="new-password"
          invalid={Boolean(state.fieldErrors?.confirm)}
        />
        {state.fieldErrors?.confirm ? (
          <p className="field-error">{state.fieldErrors.confirm}</p>
        ) : null}
      </div>

      <button className="btn" type="submit" disabled={pending}>
        {pending ? "Saving..." : "Save new password"}
      </button>
    </form>
  );
}

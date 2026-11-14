"use client";

import { useActionState } from "react";

import { PasswordInput } from "@/components/password-input";
import {
  changePasswordAction,
  updatePhoneAction,
} from "@/lib/actions/profile";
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

export function ChangePasswordForm() {
  const [state, formAction, pending] = useActionState(
    changePasswordAction,
    initialState,
  );

  return (
    <form action={formAction} className="form" noValidate>
      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.message ? (
        <p className="notice" role="status">
          {state.message}
        </p>
      ) : null}

      <div className="field">
        <label htmlFor="current-password">Current password</label>
        <PasswordInput
          id="current-password"
          name="currentPassword"
          autoComplete="current-password"
          invalid={Boolean(state.fieldErrors?.currentPassword)}
        />
        {state.fieldErrors?.currentPassword ? (
          <p className="field-error">{state.fieldErrors.currentPassword}</p>
        ) : null}
      </div>

      <div className="field">
        <label htmlFor="new-password">New password</label>
        <PasswordInput
          id="new-password"
          name="newPassword"
          autoComplete="new-password"
          describedBy="new-password-hint"
          invalid={Boolean(state.fieldErrors?.newPassword)}
        />
        <p className="hint" id="new-password-hint">
          At least 10 characters, with a letter and a number.
        </p>
        {state.fieldErrors?.newPassword ? (
          <p className="field-error">{state.fieldErrors.newPassword}</p>
        ) : null}
      </div>

      <div className="field">
        <label htmlFor="confirm-password">Repeat new password</label>
        <PasswordInput
          id="confirm-password"
          name="confirmPassword"
          autoComplete="new-password"
          invalid={Boolean(state.fieldErrors?.confirmPassword)}
        />
        {state.fieldErrors?.confirmPassword ? (
          <p className="field-error">{state.fieldErrors.confirmPassword}</p>
        ) : null}
      </div>

      <button className="btn" type="submit" disabled={pending}>
        {pending ? "Changing..." : "Change password"}
      </button>
    </form>
  );
}

"use client";

import { useActionState } from "react";

import { PasswordInput } from "@/components/password-input";
import { registerAction } from "@/lib/actions/auth";
import type { AuthState } from "@/lib/auth-types";

const initialState: AuthState = {};

export function RegisterForm() {
  const [state, formAction, pending] = useActionState(
    registerAction,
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
        <label htmlFor="name">Name</label>
        <input
          id="name"
          name="name"
          type="text"
          autoComplete="name"
          defaultValue={state.fields?.name ?? ""}
          aria-invalid={state.fieldErrors?.name ? true : undefined}
          required
        />
        {state.fieldErrors?.name ? (
          <p className="field-error">{state.fieldErrors.name}</p>
        ) : null}
      </div>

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

      <div className="field">
        <label htmlFor="phone">Cell number</label>
        <input
          id="phone"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="082 123 4567"
          defaultValue={state.fields?.phone ?? ""}
          aria-invalid={state.fieldErrors?.phone ? true : undefined}
          required
        />
        <p className="hint">
          A South African mobile number. We will use it to confirm it is you.
        </p>
        {state.fieldErrors?.phone ? (
          <p className="field-error">{state.fieldErrors.phone}</p>
        ) : null}
      </div>

      <div className="field">
        <label htmlFor="password">Password</label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          describedBy="password-hint"
          invalid={Boolean(state.fieldErrors?.password)}
        />
        <p className="hint" id="password-hint">
          At least 10 characters, with a letter and a number.
        </p>
        {state.fieldErrors?.password ? (
          <p className="field-error">{state.fieldErrors.password}</p>
        ) : null}
      </div>

      <button className="btn" type="submit" disabled={pending}>
        {pending ? "Creating account..." : "Create account"}
      </button>
    </form>
  );
}

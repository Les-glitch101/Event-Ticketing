"use client";

import { useActionState } from "react";

import { PasswordInput } from "@/components/password-input";
import { signInAction } from "@/lib/actions/auth";
import type { AuthState } from "@/lib/auth-types";

const initialState: AuthState = {};

export function SignInForm() {
  const [state, formAction, pending] = useActionState(
    signInAction,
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

      <div className="field">
        <label htmlFor="password">Password</label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="current-password"
          invalid={Boolean(state.fieldErrors?.password)}
        />
        {state.fieldErrors?.password ? (
          <p className="field-error">{state.fieldErrors.password}</p>
        ) : null}
      </div>

      <button className="btn" type="submit" disabled={pending}>
        {pending ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}

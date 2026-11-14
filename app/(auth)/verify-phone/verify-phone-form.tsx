"use client";

import { useActionState, useEffect, useState } from "react";

import {
  resendPhoneCodeAction,
  verifyPhoneAction,
} from "@/lib/actions/phone";
import { OTP_RESEND_SECONDS } from "@/lib/otp-rules";
import type { PhoneState } from "@/lib/phone-types";

const initialState: PhoneState = {};

export function VerifyPhoneForm({ waitSeconds }: { waitSeconds: number }) {
  const [verifyState, verifyAction, verifying] = useActionState(
    verifyPhoneAction,
    initialState,
  );
  const [resendState, resendAction, resending] = useActionState(
    resendPhoneCodeAction,
    initialState,
  );
  const [remaining, setRemaining] = useState(waitSeconds);

  // One timer per second while the cooldown lasts; it stops itself at zero.
  useEffect(() => {
    if (remaining <= 0) {
      return;
    }
    const timer = setTimeout(
      () => setRemaining((value) => Math.max(0, value - 1)),
      1000,
    );
    return () => clearTimeout(timer);
  }, [remaining]);

  // The server starts a fresh cooldown after a successful resend, so the button
  // follows it without needing a reload.
  useEffect(() => {
    if (resendState.message) {
      setRemaining(OTP_RESEND_SECONDS);
    }
  }, [resendState.message]);

  return (
    <>
      <form action={verifyAction} className="form" noValidate>
        {verifyState.error ? (
          <p className="form-error" role="alert">
            {verifyState.error}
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
            aria-invalid={verifyState.fieldError ? true : undefined}
            required
          />
          {verifyState.fieldError ? (
            <p className="field-error">{verifyState.fieldError}</p>
          ) : null}
        </div>

        <button className="btn" type="submit" disabled={verifying}>
          {verifying ? "Checking..." : "Verify number"}
        </button>
      </form>

      <form action={resendAction} className="form">
        {resendState.error ? (
          <p className="form-error" role="alert">
            {resendState.error}
          </p>
        ) : null}
        {resendState.message ? (
          <p className="notice" role="status">
            {resendState.message}
          </p>
        ) : null}

        <button
          className="btn btn-quiet"
          type="submit"
          disabled={resending || remaining > 0}
        >
          {remaining > 0
            ? `Send a new code in ${remaining}s`
            : resending
              ? "Sending..."
              : "Send a new code"}
        </button>
      </form>
    </>
  );
}

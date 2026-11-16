"use client";

import { useActionState, useEffect, useState } from "react";

import {
  resendEmailCodeAction,
  verifyEmailAction,
} from "@/lib/actions/verification";
import type { EmailState } from "@/lib/email-types";
import { OTP_RESEND_SECONDS } from "@/lib/otp-rules";

const initialState: EmailState = {};

export function VerifyEmailForm({ waitSeconds }: { waitSeconds: number }) {
  const [verifyState, verifyAction, verifying] = useActionState(
    verifyEmailAction,
    initialState,
  );
  const [resendState, resendAction, resending] = useActionState(
    resendEmailCodeAction,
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
          {verifying ? "Checking..." : "Verify email"}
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

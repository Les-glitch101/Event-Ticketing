"use client";

import { useActionState, useEffect, useState } from "react";

import {
  cancelPhoneChangeAction,
  confirmPhoneChangeAction,
  confirmStudentEmailAction,
  resendStudentEmailCodeAction,
  submitStudentVerificationAction,
  updatePhoneAction,
} from "@/lib/actions/profile";
import { EmailSpamHint } from "@/components/email-hint";
import { OTP_RESEND_SECONDS } from "@/lib/otp-rules";
import type {
  ProfileState,
  StudentVerificationState,
} from "@/lib/profile-types";

const initialState: ProfileState = {};
const studentInitialState: StudentVerificationState = {};

export function UpdatePhoneForm({ defaultPhone }: { defaultPhone: string | null }) {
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

      {state.message ? (
        <p className="notice" role="status">
          {state.message}
        </p>
      ) : null}

      <div className="field">
        <label htmlFor="phone">New number</label>
        <input
          id="phone"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="082 123 4567"
          defaultValue={state.fields?.phone ?? defaultPhone ?? ""}
          aria-invalid={state.fieldErrors?.phone ? true : undefined}
          required
        />
        {state.fieldErrors?.phone ? (
          <p className="field-error">{state.fieldErrors.phone}</p>
        ) : null}
      </div>

      <button className="btn" type="submit" disabled={pending}>
        {pending ? "Sending code..." : "Send code to account email"}
      </button>
    </form>
  );
}

export function PhoneChangeCodeForm({
  pendingPhone,
  maskedEmail,
  previewCode,
  waitSeconds,
}: {
  pendingPhone: string;
  maskedEmail: string;
  previewCode: string | null;
  waitSeconds: number;
}) {
  const [verifyState, verifyAction, verifying] = useActionState(
    confirmPhoneChangeAction,
    initialState,
  );
  // Asking for the number again issues a fresh code, so the resend button posts
  // the pending number through the same action as the first request.
  const [resendState, resendAction, resending] = useActionState(
    updatePhoneAction,
    initialState,
  );
  const [remaining, setRemaining] = useState(waitSeconds);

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

  useEffect(() => {
    if (resendState.message) {
      setRemaining(OTP_RESEND_SECONDS);
    }
  }, [resendState.message]);

  return (
    <>
      <p className="notice" role="status">
        A code is on its way to <strong>{maskedEmail}</strong> to confirm{" "}
        <strong>{pendingPhone}</strong>. The new number is only saved once the
        code is entered.
      </p>

      <EmailSpamHint />

      {previewCode ? (
        <p className="notice" role="status">
          <strong>Development only.</strong> Email is not configured, so no
          message was sent. Your code is <code>{previewCode}</code>.
        </p>
      ) : null}

      <form action={verifyAction} className="form" noValidate>
        {verifyState.error ? (
          <p className="form-error" role="alert">
            {verifyState.error}
          </p>
        ) : null}

        <div className="field">
          <label htmlFor="phoneChangeCode">6-digit code</label>
          <input
            id="phoneChangeCode"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            placeholder="123456"
            aria-invalid={verifyState.fieldErrors?.code ? true : undefined}
            required
          />
          {verifyState.fieldErrors?.code ? (
            <p className="field-error">{verifyState.fieldErrors.code}</p>
          ) : null}
        </div>

        <button className="btn" type="submit" disabled={verifying}>
          {verifying ? "Checking..." : "Save new number"}
        </button>
      </form>

      <form action={resendAction} className="form">
        <input type="hidden" name="phone" value={pendingPhone} />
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

      {/* A mistyped number should not trap the person on the code form. This
          clears the pending row and returns to the field with the number they
          typed, ready to be corrected. */}
      <form action={cancelPhoneChangeAction} className="form">
        <input type="hidden" name="phone" value={pendingPhone} />
        <button className="btn btn-quiet" type="submit">
          Use a different number
        </button>
      </form>
    </>
  );
}

export function StudentVerificationForm({
  currentEmail,
}: {
  currentEmail: string | null;
}) {
  const [state, formAction, pending] = useActionState(
    submitStudentVerificationAction,
    studentInitialState,
  );

  // React encodes the student card file itself when the action is a function,
  // so there is no encType here: setting one only draws a console warning.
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
        <label htmlFor="studentEmail">Student email</label>
        <input
          id="studentEmail"
          name="studentEmail"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="lesiamo@ctutraining.co.za"
          defaultValue={state.fields?.studentEmail ?? currentEmail ?? ""}
          aria-invalid={state.fieldErrors?.studentEmail ? true : undefined}
          required
        />
        <p className="hint">
          Use the email address your institution issued. We send a 6-digit code
          there to confirm it belongs to you.
        </p>
        {state.fieldErrors?.studentEmail ? (
          <p className="field-error">{state.fieldErrors.studentEmail}</p>
        ) : null}
      </div>

      <div className="field">
        <label htmlFor="studentCard">Student card photo</label>
        <input
          id="studentCard"
          name="studentCard"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          aria-invalid={state.fieldErrors?.studentCard ? true : undefined}
          required
        />
        <p className="hint">
          Take a clear photo showing your name and student details. JPG, PNG or
          WebP, up to 4 MB. An admin reviews it after the email is confirmed.
        </p>
        {state.fieldErrors?.studentCard ? (
          <p className="field-error">{state.fieldErrors.studentCard}</p>
        ) : null}
      </div>

      <button className="btn" type="submit" disabled={pending}>
        {pending ? "Sending code..." : "Send code to student email"}
      </button>
    </form>
  );
}

export function StudentEmailCodeForm({
  maskedEmail,
  previewCode,
  waitSeconds,
}: {
  maskedEmail: string;
  previewCode: string | null;
  waitSeconds: number;
}) {
  const [verifyState, verifyAction, verifying] = useActionState(
    confirmStudentEmailAction,
    studentInitialState,
  );
  const [resendState, resendAction, resending] = useActionState(
    resendStudentEmailCodeAction,
    studentInitialState,
  );
  const [remaining, setRemaining] = useState(waitSeconds);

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

  useEffect(() => {
    if (resendState.message) {
      setRemaining(OTP_RESEND_SECONDS);
    }
  }, [resendState.message]);

  return (
    <>
      <p className="hint">
        We sent a 6-digit code to <strong>{maskedEmail}</strong>. Enter it below
        to confirm the address. The card review only starts after this step.
      </p>

      <EmailSpamHint />

      {previewCode ? (
        <p className="notice" role="status">
          <strong>Development only.</strong> Email is not configured, so no
          message was sent. Your code is <code>{previewCode}</code>.
        </p>
      ) : null}

      <form action={verifyAction} className="form" noValidate>
        {verifyState.error ? (
          <p className="form-error" role="alert">
            {verifyState.error}
          </p>
        ) : null}

        <div className="field">
          <label htmlFor="studentEmailCode">6-digit code</label>
          <input
            id="studentEmailCode"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            placeholder="123456"
            aria-invalid={verifyState.fieldErrors?.code ? true : undefined}
            required
          />
          {verifyState.fieldErrors?.code ? (
            <p className="field-error">{verifyState.fieldErrors.code}</p>
          ) : null}
        </div>

        <button className="btn" type="submit" disabled={verifying}>
          {verifying ? "Checking..." : "Confirm student email"}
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

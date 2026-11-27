"use client";

import { useActionState, useEffect, useState } from "react";

import { EmailSpamHint } from "@/components/email-hint";
import {
  cancelBankDetailsAction,
  confirmBankDetailsAction,
  requestBankDetailsAction,
  resendBankCodeAction,
} from "@/lib/actions/profile";
import { SA_BANKS } from "@/lib/bank-rules";
import { OTP_RESEND_SECONDS } from "@/lib/otp-rules";
import type { ProfileState } from "@/lib/profile-types";

const initialState: ProfileState = {};

type SavedBank = {
  bankName: string;
  accountHolder: string;
  accountLast4: string;
  branchCode: string;
} | null;

// The account number is never pre-filled because it is never stored: only the
// last four digits are. Changing the account means typing the whole number
// again, which is also what a real checkout would ask for.
export function BankDetailsForm({ saved }: { saved: SavedBank }) {
  const [state, formAction, pending] = useActionState(
    requestBankDetailsAction,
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
        <label htmlFor="bankName">Bank</label>
        <select
          id="bankName"
          name="bankName"
          defaultValue={saved?.bankName ?? ""}
          aria-invalid={state.fieldErrors?.bankName ? true : undefined}
          required
        >
          <option value="" disabled>
            Choose your bank
          </option>
          {SA_BANKS.map((bank) => (
            <option key={bank} value={bank}>
              {bank}
            </option>
          ))}
        </select>
        {state.fieldErrors?.bankName ? (
          <p className="field-error">{state.fieldErrors.bankName}</p>
        ) : null}
      </div>

      <div className="field">
        <label htmlFor="accountHolder">Account holder's name</label>
        <input
          id="accountHolder"
          name="accountHolder"
          autoComplete="name"
          maxLength={80}
          defaultValue={state.fields?.accountHolder ?? saved?.accountHolder ?? ""}
          aria-invalid={state.fieldErrors?.accountHolder ? true : undefined}
          required
        />
        {state.fieldErrors?.accountHolder ? (
          <p className="field-error">{state.fieldErrors.accountHolder}</p>
        ) : null}
      </div>

      <div className="field">
        <label htmlFor="accountNumber">Account number</label>
        <input
          id="accountNumber"
          name="accountNumber"
          inputMode="numeric"
          autoComplete="off"
          maxLength={13}
          placeholder={saved ? "Enter the whole number to change it" : ""}
          aria-invalid={state.fieldErrors?.accountNumber ? true : undefined}
          onChange={(event) => {
            // Thirteen digits is the cap, so the extra ones are dropped as
            // they are typed instead of being rejected on submit. The
            // maxLength attribute alone is not enough: a paste or a
            // programmatic set can overshoot it.
            event.currentTarget.value = event.currentTarget.value
              .replace(/\D/g, "")
              .slice(0, 13);
          }}
          required
        />
        <p className="hint">
          6 to 13 digits. Only the last four are kept.
        </p>
        {state.fieldErrors?.accountNumber ? (
          <p className="field-error">{state.fieldErrors.accountNumber}</p>
        ) : null}
      </div>

      <div className="field">
        <label htmlFor="branchCode">Branch code</label>
        <input
          id="branchCode"
          name="branchCode"
          inputMode="numeric"
          maxLength={6}
          defaultValue={state.fields?.branchCode ?? saved?.branchCode ?? ""}
          aria-invalid={state.fieldErrors?.branchCode ? true : undefined}
          required
        />
        {state.fieldErrors?.branchCode ? (
          <p className="field-error">{state.fieldErrors.branchCode}</p>
        ) : null}
      </div>

      <button className="btn" type="submit" disabled={pending}>
        {pending ? "Sending code..." : "Send code to confirm"}
      </button>
    </form>
  );
}

export function BankCodeForm({
  bankName,
  accountLast4,
  maskedEmail,
  previewCode,
  waitSeconds,
}: {
  bankName: string;
  accountLast4: string;
  maskedEmail: string;
  previewCode: string | null;
  waitSeconds: number;
}) {
  const [verifyState, verifyAction, verifying] = useActionState(
    confirmBankDetailsAction,
    initialState,
  );
  const [resendState, resendAction, resending] = useActionState(
    resendBankCodeAction,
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
        A code is on its way to <strong>{maskedEmail}</strong> to confirm the{" "}
        <strong>
          {bankName} account ending {accountLast4}
        </strong>
        . Nothing is saved until the code is entered.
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
          <label htmlFor="bankCode">6-digit code</label>
          <input
            id="bankCode"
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
          {verifying ? "Checking..." : "Save banking details"}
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

      <form action={cancelBankDetailsAction} className="form">
        <button className="btn btn-quiet" type="submit">
          Enter different details
        </button>
      </form>
    </>
  );
}

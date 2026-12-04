"use client";

import { useActionState, useState } from "react";

import type { DiscountState } from "@/lib/discount-types";

type Props = {
  action: (state: DiscountState, formData: FormData) => Promise<DiscountState>;
  eventId: string;
};

export function DiscountCodeForm({ action, eventId }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const [kind, setKind] = useState<"percent" | "amount">(
    (state.fields?.kind as "percent" | "amount" | undefined) ?? "percent",
  );
  const values = state.fields ?? {};

  return (
    <form action={formAction} className="form" noValidate>
      <input type="hidden" name="eventId" value={eventId} />

      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.saved ? <p className="notice">Discount code created.</p> : null}

      <div className="field-row two">
        <div className="field">
          <label htmlFor="discount-code">Code</label>
          <input
            id="discount-code"
            name="code"
            type="text"
            defaultValue={values.code ?? ""}
            placeholder="STUDENT20"
            autoCapitalize="characters"
            aria-describedby="discount-code-hint"
            aria-invalid={state.fieldErrors?.code ? true : undefined}
            required
          />
          <p className="hint" id="discount-code-hint">
            Letters, numbers and dashes. Case does not matter.
          </p>
          {state.fieldErrors?.code ? (
            <p className="field-error">{state.fieldErrors.code}</p>
          ) : null}
        </div>

        <div className="field">
          <label htmlFor="discount-kind">Type</label>
          <select
            id="discount-kind"
            name="kind"
            value={kind}
            onChange={(event) =>
              setKind(event.target.value === "amount" ? "amount" : "percent")
            }
          >
            <option value="percent">Percentage off</option>
            <option value="amount">Rand amount off</option>
          </select>
        </div>
      </div>

      <div className="field-row two">
        <div className="field">
          <label htmlFor="discount-value">
            {kind === "percent" ? "Percentage off" : "Amount off in rand"}
          </label>
          <input
            id="discount-value"
            name="value"
            type="text"
            inputMode={kind === "percent" ? "numeric" : "decimal"}
            defaultValue={values.value ?? ""}
            placeholder={kind === "percent" ? "20" : "20.00"}
            aria-invalid={state.fieldErrors?.value ? true : undefined}
            required
          />
          {state.fieldErrors?.value ? (
            <p className="field-error">{state.fieldErrors.value}</p>
          ) : null}
        </div>

        <div className="field">
          <label htmlFor="discount-max-uses">Maximum bookings</label>
          <input
            id="discount-max-uses"
            name="maxUses"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            defaultValue={values.maxUses ?? ""}
            placeholder="Unlimited"
            aria-describedby="discount-max-uses-hint"
            aria-invalid={state.fieldErrors?.maxUses ? true : undefined}
          />
          <p className="hint" id="discount-max-uses-hint">
            One paid booking counts as one use, however many seats it buys.
          </p>
          {state.fieldErrors?.maxUses ? (
            <p className="field-error">{state.fieldErrors.maxUses}</p>
          ) : null}
        </div>
      </div>

      <div className="field">
        <label htmlFor="discount-expires">Expires</label>
        <input
          id="discount-expires"
          name="expiresAt"
          type="datetime-local"
          defaultValue={values.expiresAt ?? ""}
          aria-describedby="discount-expires-hint"
          aria-invalid={state.fieldErrors?.expiresAt ? true : undefined}
        />
        <p className="hint" id="discount-expires-hint">
          Johannesburg time. Leave it blank for a code that does not expire.
        </p>
        {state.fieldErrors?.expiresAt ? (
          <p className="field-error">{state.fieldErrors.expiresAt}</p>
        ) : null}
      </div>

      <div>
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Creating..." : "Create code"}
        </button>
      </div>
    </form>
  );
}

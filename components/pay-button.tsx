"use client";

import { useFormStatus } from "react-dom";

import { formatRand } from "@/lib/datetime";

// useFormStatus reads the surrounding <form>'s action state, so the button is
// disabled from the first submit until the action redirects or returns. The
// server's conditional payment claim remains the real guard; this only stops an
// obvious double click before it becomes a second request.
export function PayButton({ amountCents }: { amountCents: number }) {
  const { pending } = useFormStatus();

  return (
    <button className="btn" type="submit" disabled={pending}>
      {pending
        ? "Processing payment..."
        : `Pay ${formatRand(amountCents)} (simulated)`}
    </button>
  );
}

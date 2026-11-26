"use client";

import { useEffect, useState } from "react";

import { resendTicketEmailAction } from "@/lib/actions/tickets";
import { formatMinutesLeft } from "@/lib/countdown";

// A ticket email goes out at most once every fifteen minutes, so the button
// says how long is left rather than simply being greyed out. The server sends
// the starting value; this only counts it down.
export function TicketResendButton({
  ticketId,
  waitSeconds,
}: {
  ticketId: string;
  waitSeconds: number;
}) {
  const [remaining, setRemaining] = useState(waitSeconds);

  // After a resend the page is re-rendered with the fresh server value, which is
  // the truth; a timer that started before it must not win.
  useEffect(() => {
    setRemaining(waitSeconds);
  }, [waitSeconds]);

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

  return (
    <form action={resendTicketEmailAction}>
      <input type="hidden" name="ticketId" value={ticketId} />
      <button
        className="btn btn-quiet btn-small"
        type="submit"
        disabled={remaining > 0}
      >
        {remaining > 0
          ? `Email ticket again in ${formatMinutesLeft(remaining)}`
          : "Email ticket again"}
      </button>
    </form>
  );
}

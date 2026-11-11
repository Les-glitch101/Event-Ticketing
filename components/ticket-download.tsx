"use client";

import { useState } from "react";

import {
  renderTicketPng,
  ticketFileName,
  type TicketCard,
} from "@/lib/ticket-image";

// US-13. Both buttons are plain browser work: the PNG is drawn on a canvas in
// the page, and printing is the browser's own print dialog. Nothing is sent to
// the server, which is why a ticket can be saved from a train with no signal.
export function TicketDownload({ card }: { card: TicketCard }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function handleDownload() {
    setBusy(true);
    setProblem(null);

    try {
      const blob = await renderTicketPng(card);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = ticketFileName(card.code);
      document.body.appendChild(link);
      link.click();
      link.remove();
      // The download has started; revoking later keeps Safari from cancelling it.
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (error) {
      setProblem(
        error instanceof Error
          ? error.message
          : "The ticket image could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ticket-actions">
      <button className="btn" type="button" onClick={handleDownload} disabled={busy}>
        {busy ? "Saving..." : "Save ticket as PNG"}
      </button>
      <button
        className="btn btn-quiet"
        type="button"
        onClick={() => window.print()}
      >
        Print ticket
      </button>
      {problem ? (
        <p className="form-error" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

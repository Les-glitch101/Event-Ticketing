"use client";

import { useState } from "react";

import {
  renderTicketPdf,
  renderTicketPng,
  ticketFileName,
  ticketPdfFileName,
  type TicketCard,
} from "@/lib/ticket-image";

type Saving = "png" | "pdf" | null;

// US-13. Everything here is browser work: the images are drawn on a canvas in
// the page and a PDF is assembled from that canvas, so nothing needs a server
// and a ticket can still be saved from a train with no signal.
export function TicketDownload({ card }: { card: TicketCard }) {
  const [saving, setSaving] = useState<Saving>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function save(kind: Exclude<Saving, null>) {
    setSaving(kind);
    setProblem(null);

    try {
      const blob =
        kind === "pdf" ? await renderTicketPdf(card) : await renderTicketPng(card);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download =
        kind === "pdf" ? ticketPdfFileName(card.code) : ticketFileName(card.code);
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
      setSaving(null);
    }
  }

  return (
    <div className="ticket-actions">
      <button
        className="btn"
        type="button"
        onClick={() => save("png")}
        disabled={saving !== null}
      >
        {saving === "png" ? "Saving..." : "Save ticket as PNG"}
      </button>
      <button
        className="btn btn-quiet"
        type="button"
        onClick={() => save("pdf")}
        disabled={saving !== null}
      >
        {saving === "pdf" ? "Saving..." : "Save ticket as PDF"}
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

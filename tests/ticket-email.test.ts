import { describe, expect, it } from "vitest";

import { formatRand } from "@/lib/datetime";
import {
  buildCalendarInvite,
  buildTicketEmail,
  buildTicketPdf,
  type EmailTicket,
} from "@/lib/ticket-email";

const ticket: EmailTicket = {
  code: "TIX7K4M9Q2XR",
  pricePaidCents: 9_600,
  ticketType: { name: "Standard", priceCents: 12_000 },
  discountCode: { code: "STUDENT20" },
  event: {
    title: "Jazz Night, at the Lab",
    venue: "The Lab, Braamfontein",
    location: null,
    startsAt: new Date("2026-11-21T17:00:00Z"),
    endsAt: new Date("2026-11-21T22:00:00Z"),
  },
};

const second: EmailTicket = {
  ...ticket,
  code: "TIX3P8N5W6QD",
  pricePaidCents: 12_000,
  discountCode: null,
};

function pdfText(bytes: Uint8Array) {
  return new TextDecoder("latin1").decode(bytes);
}

describe("ticket PDF for email", () => {
  it("is a complete single-page PDF", () => {
    const body = pdfText(buildTicketPdf(ticket, "Thandi Mokoena"));

    expect(body.startsWith("%PDF-1.4\n")).toBe(true);
    expect(body.endsWith("%%EOF\n")).toBe(true);
    expect(body).toContain("/Type /Page ");
    expect(body).toContain("/MediaBox [0 0 595.28 841.89]");
    expect(body).toContain("/BaseFont /Helvetica");
    expect(body).toContain("trailer");
  });

  it("prints the paid price, the code and the attendee", () => {
    const body = pdfText(buildTicketPdf(ticket, "Thandi Mokoena"));

    expect(body).toContain(formatRand(9_600));
    expect(body).toContain("TIX7K4M9Q2XR");
    expect(body).toContain("Thandi Mokoena");
    expect(body).toContain("STUDENT20");
  });

  it("prints the street address under the venue when the event has one", () => {
    const located = {
      ...ticket,
      event: {
        ...ticket.event,
        location: "1 Juta Street, Braamfontein",
      },
    };

    const body = pdfText(buildTicketPdf(located, "Thandi Mokoena"));
    expect(body).toContain("The Lab, Braamfontein");
    expect(body).toContain("1 Juta Street, Braamfontein");

    // An event with no location prints no address block at all.
    expect(pdfText(buildTicketPdf(ticket, "Thandi Mokoena"))).not.toContain(
      "1 Juta Street",
    );
  });

  it("centres every line and keeps the price line in plain ASCII", () => {
    const body = pdfText(buildTicketPdf(ticket, "Thandi Mokoena"));

    expect(body).not.toContain("?");
    expect(body).toContain("Standard - ");

    const placed = [...body.matchAll(/BT \/F[12] [\d.]+ Tf ([\d.]+) [\d.]+ Td/g)];
    expect(placed.length).toBeGreaterThan(5);
    for (const match of placed) {
      expect(Number(match[1])).toBeGreaterThan(100);
    }
  });

  it("draws the QR as filled rectangles", () => {
    const body = pdfText(buildTicketPdf(ticket, "Thandi Mokoena"));

    // The matrix always has a finder pattern, so there are many filled modules.
    const rectangles = body.match(/[\d.]+ [\d.]+ [\d.]+ [\d.]+ re\n/g) ?? [];
    expect(rectangles.length).toBeGreaterThan(50);
  });
});

describe("calendar invite", () => {
  it("wraps the event in a VCALENDAR with UTC times", () => {
    const ics = buildCalendarInvite(ticket);

    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("VERSION:2.0");
    expect(ics).toContain("DTSTART:20261121T170000Z");
    expect(ics).toContain("DTEND:20261121T220000Z");
    expect(ics).toContain("UID:TIX7K4M9Q2XR@event-ticketing");
    expect(ics.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
  });

  it("escapes commas and semicolons in text fields", () => {
    const ics = buildCalendarInvite(ticket);

    expect(ics).toContain("SUMMARY:Jazz Night\\, at the Lab");
    expect(ics).toContain("LOCATION:The Lab\\, Braamfontein");
  });

  it("puts the street address in the location field when the event has one", () => {
    const ics = buildCalendarInvite({
      ...ticket,
      event: {
        ...ticket.event,
        location: "1 Juta Street, Braamfontein",
      },
    });

    expect(ics).toContain(
      "LOCATION:The Lab\\, Braamfontein\\, 1 Juta Street\\, Braamfontein",
    );
  });
});

describe("ticket email", () => {
  it("escapes attendee and event text in the HTML body", () => {
    const unsafe = {
      ...ticket,
      event: {
        ...ticket.event,
        title: 'Jazz <script>alert("x")</script>',
        venue: "The Lab & Bar",
        location: "1 Juta Street & Co",
      },
    };
    const built = buildTicketEmail("<b>Thandi</b>", [unsafe]);

    expect(built.html).not.toContain('<script>alert("x")</script>');
    expect(built.html).not.toContain("<b>Thandi</b>");
    expect(built.html).toContain("Jazz &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(built.html).toContain("The Lab &amp; Bar");
    expect(built.html).toContain("1 Juta Street &amp; Co");
    expect(built.text).toContain("Location: 1 Juta Street & Co");
    expect(built.html).toContain("Hi &lt;b&gt;Thandi&lt;/b&gt;");
  });

  it("uses the paid total and attaches one PDF per ticket plus an invite", () => {
    const built = buildTicketEmail("Thandi Mokoena", [ticket, second]);

    expect(built.subject).toBe("2 tickets for Jazz Night, at the Lab");
    expect(built.text).toContain(`Paid: ${formatRand(21_600)}`);
    expect(built.html).toContain(formatRand(21_600));
    // No location line for an event that has no location set.
    expect(built.text).not.toContain("Location:");

    const pdfs = built.attachments.filter(
      (file) => file.type === "application/pdf",
    );
    const invites = built.attachments.filter(
      (file) => file.type === "text/calendar",
    );

    expect(pdfs).toHaveLength(2);
    expect(invites).toHaveLength(1);
    expect(pdfs.map((file) => file.filename)).toEqual([
      "ticket-TIX7K4M9Q2XR.pdf",
      "ticket-TIX3P8N5W6QD.pdf",
    ]);
    expect(invites[0].filename).toBe("event-JAZZNIGHTATTHELAB.ics");
    expect(pdfText(pdfs[0].content).startsWith("%PDF-1.4")).toBe(true);
    expect(new TextDecoder().decode(invites[0].content)).toContain(
      "BEGIN:VCALENDAR",
    );
  });
});

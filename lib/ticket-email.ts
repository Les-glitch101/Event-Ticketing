import QRCode from "qrcode";

import { formatRand, formatWhen } from "@/lib/datetime";
import { sendEmail, type EmailAttachment } from "@/lib/email";
import { RuleError } from "@/lib/events";
import { prisma } from "@/lib/prisma";

// The on-screen PDF is drawn in the browser, which cannot run inside a server
// action. This is a second, smaller PDF: text in Helvetica and the QR drawn as
// rectangles, so the email attachment needs no canvas and no native library.

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 50;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const QR_SIZE = 240;
const QR_TOP = 300;

const encoder = new TextEncoder();

// Glyph widths from the Helvetica AFM, in 1/1000 em. Without them a line can
// be wrapped but not centred, so a small table earns its keep.
const HELVETICA_WIDTHS: Record<string, number> = {
  " ": 278, "!": 278, '"': 355, "#": 556, "$": 556, "%": 889, "&": 667,
  "'": 191, "(": 333, ")": 333, "*": 389, "+": 584, ",": 278, "-": 333,
  ".": 278, "/": 278, ":": 278, ";": 278, "<": 584, "=": 584, ">": 584,
  "?": 556, "@": 1015, "A": 667, "B": 667, "C": 722, "D": 722, "E": 667,
  "F": 611, "G": 778, "H": 722, "I": 278, "J": 500, "K": 667, "L": 556,
  "M": 833, "N": 722, "O": 778, "P": 667, "Q": 778, "R": 722, "S": 667,
  "T": 611, "U": 722, "V": 667, "W": 944, "X": 667, "Y": 667, "Z": 611,
  "[": 278, "\\": 278, "]": 278, "^": 469, "_": 556, "`": 333, "a": 556,
  "b": 556, "c": 500, "d": 556, "e": 556, "f": 278, "g": 556, "h": 556,
  "i": 222, "j": 222, "k": 500, "l": 222, "m": 833, "n": 556, "o": 556,
  "p": 556, "q": 556, "r": 333, "s": 500, "t": 278, "u": 556, "v": 500,
  "w": 722, "x": 500, "y": 500, "z": 500, "{": 334, "|": 260, "}": 334,
  "~": 584,
};

const HELVETICA_BOLD_WIDTHS: Record<string, number> = {
  " ": 278, "!": 333, '"': 474, "#": 556, "$": 556, "%": 889, "&": 722,
  "'": 238, "(": 333, ")": 333, "*": 389, "+": 584, ",": 278, "-": 333,
  ".": 278, "/": 278, ":": 333, ";": 333, "<": 584, "=": 584, ">": 584,
  "?": 611, "@": 975, "A": 722, "B": 722, "C": 722, "D": 722, "E": 667,
  "F": 611, "G": 778, "H": 722, "I": 278, "J": 556, "K": 722, "L": 611,
  "M": 833, "N": 722, "O": 778, "P": 667, "Q": 778, "R": 722, "S": 667,
  "T": 611, "U": 722, "V": 667, "W": 944, "X": 667, "Y": 667, "Z": 611,
  "[": 333, "\\": 278, "]": 333, "^": 584, "_": 556, "`": 333, "a": 556,
  "b": 611, "c": 556, "d": 611, "e": 556, "f": 333, "g": 611, "h": 611,
  "i": 278, "j": 278, "k": 556, "l": 278, "m": 889, "n": 611, "o": 611,
  "p": 611, "q": 611, "r": 389, "s": 556, "t": 333, "u": 611, "v": 556,
  "w": 778, "x": 556, "y": 556, "z": 500, "{": 389, "|": 280, "}": 389,
  "~": 584,
};

for (let digit = 0; digit <= 9; digit += 1) {
  HELVETICA_WIDTHS[String(digit)] = 556;
  HELVETICA_BOLD_WIDTHS[String(digit)] = 556;
}

export type EmailTicket = {
  code: string;
  pricePaidCents: number;
  ticketType: { name: string; priceCents: number };
  discountCode: { code: string } | null;
  event: {
    title: string;
    venue: string;
    location: string | null;
    startsAt: Date;
    endsAt: Date;
  };
};

export type BuiltEmail = {
  subject: string;
  text: string;
  html: string;
  attachments: EmailAttachment[];
};

function safeFileName(value: string, fallback: string) {
  const safe = value.replace(/[^a-z0-9]/gi, "").toUpperCase();
  return safe || fallback;
}

// Event titles, venues and attendee names are user text. The HTML part of the
// email must render them as text, not as markup.
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function escapePdf(text: string) {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[^\x20-\x7e]/g, "?");
}

function wrapText(
  text: string,
  size: number,
  bold: boolean,
  width = CONTENT_WIDTH,
) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (textWidth(candidate, size, bold) <= width || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) {
    lines.push(line);
  }
  return lines;
}

function textWidth(text: string, size: number, bold: boolean) {
  const widths = bold ? HELVETICA_BOLD_WIDTHS : HELVETICA_WIDTHS;
  let total = 0;
  for (const char of text) {
    total += widths[char] ?? 556;
  }
  return (total * size) / 1000;
}

function pdfText(font: "F1" | "F2", size: number, y: number, text: string) {
  const width = textWidth(text, size, font === "F2");
  const x = (PAGE_WIDTH - width) / 2;
  return `BT /${font} ${size} Tf ${x.toFixed(2)} ${y} Td (${escapePdf(text)}) Tj ET\n`;
}

function money(ticket: EmailTicket) {
  const paid = formatRand(ticket.pricePaidCents);
  if (ticket.discountCode && ticket.pricePaidCents < ticket.ticketType.priceCents) {
    return `${paid} with ${ticket.discountCode.code} (was ${formatRand(ticket.ticketType.priceCents)})`;
  }
  return paid;
}

export function buildTicketPdf(ticket: EmailTicket, attendeeName: string): Uint8Array {
  const qr = QRCode.create(ticket.code, { errorCorrectionLevel: "M" });
  const count = qr.modules.size;
  const module = QR_SIZE / count;
  const qrX = (PAGE_WIDTH - QR_SIZE) / 2;
  const qrY = QR_TOP;

  let content = "";
  content += "q 1 1 1 rg 0 0 595.28 841.89 re f Q\n";
  content += "0.85 0.85 0.85 RG 0.8 w 34 34 527.28 773.89 re S\n";

  content += pdfText("F1", 10, 790, "EVENT TICKETING");

  let y = 752;
  for (const line of wrapText(ticket.event.title, 24, true)) {
    content += pdfText("F2", 24, y, line);
    y -= 30;
  }

  y -= 4;
  content += pdfText("F1", 14, y, formatWhen(ticket.event.startsAt));
  y -= 24;
  for (const line of wrapText(ticket.event.venue, 12, false)) {
    content += pdfText("F1", 12, y, line);
    y -= 16;
  }
  // The address sits straight under the venue, the same order the ticket page
  // and the email use, so a printed ticket still gets someone to the door.
  if (ticket.event.location) {
    for (const line of wrapText(ticket.event.location, 12, false)) {
      content += pdfText("F1", 12, y, line);
      y -= 16;
    }
  }

  y -= 8;
  content += pdfText(
    "F1",
    13,
    y,
    `${ticket.ticketType.name} - ${money(ticket)}`,
  );
  y -= 20;
  content += pdfText("F1", 12, y, attendeeName);

  // White square under the code keeps a stray page tint from muddying it.
  content += `q 1 1 1 rg ${qrX - 6} ${qrY - 6} ${QR_SIZE + 12} ${QR_SIZE + 12} re f Q\n`;
  content += "0 0 0 rg\n";
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) {
      if (!qr.modules.get(row, column)) {
        continue;
      }
      const x = qrX + column * module;
      const yy = qrY + (count - 1 - row) * module;
      content += `${x.toFixed(2)} ${yy.toFixed(2)} ${module.toFixed(2)} ${module.toFixed(2)} re\n`;
    }
  }
  content += "f\n";

  content += pdfText("F2", 16, qrY - 30, ticket.code);
  content += pdfText(
    "F1",
    9,
    qrY - 46,
    "One scan only. Do not share this PDF.",
  );

  const stream = encoder.encode(content);
  const chunks: Uint8Array[] = [encoder.encode("%PDF-1.4\n")];
  const offsets: number[] = [];
  let length = chunks[0].length;

  const add = (chunk: Uint8Array) => {
    chunks.push(chunk);
    length += chunk.length;
  };
  const startObject = (id: number) => {
    offsets[id] = length;
    add(encoder.encode(`${id} 0 obj\n`));
  };

  startObject(1);
  add(encoder.encode("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"));
  startObject(2);
  add(encoder.encode("<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"));
  startObject(3);
  add(
    encoder.encode(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> /ProcSet [/PDF /Text] >> /Contents 6 0 R >>\nendobj\n`,
    ),
  );
  startObject(4);
  add(
    encoder.encode(
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n",
    ),
  );
  startObject(5);
  add(
    encoder.encode(
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n",
    ),
  );
  startObject(6);
  add(encoder.encode(`<< /Length ${stream.length} >>\nstream\n`));
  add(stream);
  add(encoder.encode("endstream\nendobj\n"));

  const xrefOffset = length;
  let xref = "xref\n0 7\n0000000000 65535 f \n";
  for (let id = 1; id <= 6; id += 1) {
    xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  add(encoder.encode(xref));

  const pdf = new Uint8Array(length);
  let cursor = 0;
  for (const chunk of chunks) {
    pdf.set(chunk, cursor);
    cursor += chunk.length;
  }
  return pdf;
}

function icsDate(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function icsText(text: string) {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

// RFC 5545 folds long lines at 75 octets, with a leading space on the next.
function foldIcs(line: string) {
  if (line.length <= 75) {
    return line;
  }
  const parts: string[] = [line.slice(0, 75)];
  let rest = line.slice(75);
  while (rest.length > 74) {
    parts.push(` ${rest.slice(0, 74)}`);
    rest = rest.slice(74);
  }
  if (rest) {
    parts.push(` ${rest}`);
  }
  return parts.join("\r\n");
}

export function buildCalendarInvite(ticket: EmailTicket): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Event Ticketing//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${ticket.code}@event-ticketing`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(ticket.event.startsAt)}`,
    `DTEND:${icsDate(ticket.event.endsAt)}`,
    `SUMMARY:${icsText(ticket.event.title)}`,
    // The address goes in the same field, so a calendar's map link lands on the
    // right building rather than the campus gate.
    `LOCATION:${icsText(
      ticket.event.location
        ? `${ticket.event.venue}, ${ticket.event.location}`
        : ticket.event.venue,
    )}`,
    `DESCRIPTION:${icsText(
      `${ticket.ticketType.name}, ticket ${ticket.code}. Paid ${formatRand(ticket.pricePaidCents)}.`,
    )}`,
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  return `${lines.map(foldIcs).join("\r\n")}\r\n`;
}

export function buildTicketEmail(
  attendeeName: string,
  tickets: EmailTicket[],
): BuiltEmail {
  const first = tickets[0];
  if (!first) {
    throw new Error("There are no tickets to email.");
  }

  const event = first.event;
  const totalCents = tickets.reduce(
    (sum, ticket) => sum + ticket.pricePaidCents,
    0,
  );
  const count = tickets.length;
  const subject =
    count === 1
      ? `Your ticket for ${event.title}`
      : `${count} tickets for ${event.title}`;

  const lines = [
    `Hi ${attendeeName},`,
    "",
    `Your booking for ${event.title} is confirmed.`,
    "",
    `When: ${formatWhen(event.startsAt)}`,
    `Where: ${event.venue}`,
    ...(event.location ? [`Location: ${event.location}`] : []),
    `Paid: ${formatRand(totalCents)}`,
    "",
    ...tickets.map(
      (ticket) =>
        `${ticket.ticketType.name} · ${formatRand(ticket.pricePaidCents)} · ${ticket.code}`,
    ),
    "",
    "Your ticket PDFs are attached, with a calendar invite for the event.",
    "Each QR code works once at the door, so keep the PDF to yourself.",
  ];

  const rows = tickets
    .map(
      (ticket) =>
        `<tr><td>${escapeHtml(ticket.ticketType.name)}</td><td>${formatRand(ticket.pricePaidCents)}</td><td><code>${escapeHtml(ticket.code)}</code></td></tr>`,
    )
    .join("");

  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#1f2328;line-height:1.5">
  <h1 style="font-size:22px;margin:0 0 8px">${escapeHtml(event.title)}</h1>
  <p style="margin:0 0 16px;color:#57606a">${formatWhen(event.startsAt)} · ${escapeHtml(event.venue)}${event.location ? ` · ${escapeHtml(event.location)}` : ""}</p>
  <p>Hi ${escapeHtml(attendeeName)}, your booking is confirmed.</p>
  <table style="border-collapse:collapse;width:100%;margin:16px 0">
    <thead><tr><th align="left">Ticket</th><th align="left">Paid</th><th align="left">Code</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p><strong>Total paid: ${formatRand(totalCents)}</strong></p>
  <p>Your ticket PDFs are attached, with a calendar invite for the event. Each QR code works once at the door, so keep it to yourself.</p>
</div>`;

  const attachments: EmailAttachment[] = tickets.map((ticket) => ({
    filename: `ticket-${safeFileName(ticket.code, "code")}.pdf`,
    content: buildTicketPdf(ticket, attendeeName),
    type: "application/pdf",
  }));

  attachments.push({
    filename: `event-${safeFileName(event.title, "event")}.ics`,
    content: encoder.encode(buildCalendarInvite(first)),
    type: "text/calendar",
  });

  return { subject, text: lines.join("\n"), html, attachments };
}

// Loads only the caller's own valid tickets, then sends one message for the
// batch. The attendee id is part of the query, so another person's ticket cannot
// be emailed by posting its id. Cancelled and used tickets are left out: their
// QR code would look real and be refused at the door, so sending one is worse
// than sending nothing.
export async function emailTicketsByIds(userId: string, ticketIds: string[]) {
  const tickets = await prisma.ticket.findMany({
    where: { id: { in: ticketIds }, attendeeId: userId, status: "valid" },
    orderBy: { issuedAt: "asc" },
    select: {
      code: true,
      pricePaidCents: true,
      ticketType: { select: { name: true, priceCents: true } },
      discountCode: { select: { code: true } },
      attendee: { select: { name: true, email: true } },
      event: {
        select: {
          title: true,
          venue: true,
          location: true,
          startsAt: true,
          endsAt: true,
        },
      },
    },
  });

  if (tickets.length === 0) {
    throw new RuleError(
      "Only a valid ticket can be emailed. Cancelled and used tickets are not sent.",
    );
  }

  const { attendee, ...rest } = tickets[0];
  const built = buildTicketEmail(
    attendee.name,
    tickets.map((ticket) => ({
      code: ticket.code,
      pricePaidCents: ticket.pricePaidCents,
      ticketType: ticket.ticketType,
      discountCode: ticket.discountCode,
      event: ticket.event,
    })),
  );

  const result = await sendEmail({
    to: attendee.email,
    subject: built.subject,
    text: built.text,
    html: built.html,
    attachments: built.attachments,
  });

  return result;
}

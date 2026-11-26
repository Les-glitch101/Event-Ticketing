// US-13. The ticket page draws the QR on screen; this turns the same code and
// details into a PNG or a one-page PDF the attendee can keep, so a lost
// connection at the door does not mean a lost ticket.
export type TicketCard = {
  eventTitle: string;
  when: string;
  venue: string;
  location: string | null;
  typeName: string;
  price: string;
  attendeeName: string;
  code: string;
  qr: string;
};

const WIDTH = 720;
const HEIGHT = 1000;

// A4 in points, which is what a printer and a PDF viewer both expect.
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 40;

// The code is the ticket's identity, so it is the file name. Anything that is
// not a letter or a digit is dropped rather than replaced, which keeps Windows
// and macOS from disagreeing about the result.
export function ticketFileName(code: string) {
  const safe = code.replace(/[^a-z0-9]/gi, "").toUpperCase();
  return `ticket-${safe || "code"}.png`;
}

export function ticketPdfFileName(code: string) {
  return ticketFileName(code).replace(/\.png$/, ".pdf");
}

function wrap(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width <= maxWidth || !line) {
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

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The QR image could not be drawn."));
    image.src = source;
  });
}

// One drawing routine, so the PNG, the PDF and anything printed cannot drift
// apart. It is the size of a phone screen rather than A4, because the first
// place this card is shown is a phone.
export async function renderTicketCanvas(
  card: TicketCard,
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;

  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("This browser cannot draw the ticket image.");
  }

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.strokeStyle = "#d8dee4";
  context.lineWidth = 2;
  context.strokeRect(16, 16, WIDTH - 32, HEIGHT - 32);

  context.textAlign = "center";
  context.fillStyle = "#57606a";
  context.font = "600 18px system-ui, -apple-system, Segoe UI, sans-serif";
  context.fillText("EVENT TICKETING", WIDTH / 2, 78);

  context.fillStyle = "#1f2328";
  context.font = "700 36px system-ui, -apple-system, Segoe UI, sans-serif";
  let y = 136;
  for (const line of wrap(context, card.eventTitle, WIDTH - 120)) {
    context.fillText(line, WIDTH / 2, y);
    y += 44;
  }

  context.font = "22px system-ui, -apple-system, Segoe UI, sans-serif";
  context.fillText(card.when, WIDTH / 2, y + 12);
  y += 46;

  context.fillStyle = "#57606a";
  context.fillText(card.venue, WIDTH / 2, y + 6);
  y += 40;

  // The same order as the ticket page and the emailed PDF: venue, then the
  // street address, so a saved image still gets someone to the right door.
  if (card.location) {
    context.font = "20px system-ui, -apple-system, Segoe UI, sans-serif";
    for (const line of wrap(context, card.location, WIDTH - 120)) {
      context.fillText(line, WIDTH / 2, y + 4);
      y += 28;
    }
  }

  context.fillStyle = "#1f2328";
  context.fillText(`${card.typeName} · ${card.price}`, WIDTH / 2, y + 6);
  y += 40;

  context.fillStyle = "#57606a";
  context.fillText(card.attendeeName, WIDTH / 2, y + 6);
  y += 30;

  const image = await loadImage(card.qr);
  const size = 360;
  const top = y + 24;
  context.drawImage(image, (WIDTH - size) / 2, top, size, size);

  context.fillStyle = "#1f2328";
  context.font = "600 24px ui-monospace, Menlo, Consolas, monospace";
  context.fillText(card.code, WIDTH / 2, top + size + 54);

  context.fillStyle = "#57606a";
  context.font = "18px system-ui, -apple-system, Segoe UI, sans-serif";
  context.fillText(
    "One scan only. Do not share this image.",
    WIDTH / 2,
    top + size + 94,
  );

  return canvas;
}

export async function renderTicketPng(card: TicketCard): Promise<Blob> {
  const canvas = await renderTicketCanvas(card);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/png");
  });
  if (!blob) {
    throw new Error("The browser refused to save the ticket image.");
  }
  return blob;
}

const encoder = new TextEncoder();

// A minimal PDF is a header, a handful of numbered objects, a cross-reference
// table of their byte offsets, and a trailer. Writing it here avoids adding a
// PDF library for one page that is a JPEG of the ticket.
export function buildTicketPdf(
  jpeg: Uint8Array,
  imageWidth = WIDTH,
  imageHeight = HEIGHT,
): Uint8Array {
  const scale = Math.min(
    (PAGE_WIDTH - MARGIN * 2) / imageWidth,
    (PAGE_HEIGHT - MARGIN * 2) / imageHeight,
  );
  const drawWidth = imageWidth * scale;
  const drawHeight = imageHeight * scale;
  const x = (PAGE_WIDTH - drawWidth) / 2;
  const y = (PAGE_HEIGHT - drawHeight) / 2;

  const content = encoder.encode(
    `q\n${drawWidth.toFixed(2)} 0 0 ${drawHeight.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm\n/Im0 Do\nQ\n`,
  );

  const parts: Uint8Array[] = [encoder.encode("%PDF-1.4\n")];
  const offsets: number[] = [];
  let length = parts[0].length;

  const add = (chunk: Uint8Array) => {
    parts.push(chunk);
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
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
    ),
  );

  startObject(4);
  add(
    encoder.encode(
      `<< /Type /XObject /Subtype /Image /Width ${imageWidth} /Height ${imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
    ),
  );
  add(jpeg);
  add(encoder.encode("\nendstream\nendobj\n"));

  startObject(5);
  add(encoder.encode(`<< /Length ${content.length} >>\nstream\n`));
  add(content);
  add(encoder.encode("endstream\nendobj\n"));

  const xrefOffset = length;
  let xref = "xref\n0 6\n0000000000 65535 f \n";
  for (let id = 1; id <= 5; id += 1) {
    xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  add(encoder.encode(xref));

  const pdf = new Uint8Array(length);
  let cursor = 0;
  for (const part of parts) {
    pdf.set(part, cursor);
    cursor += part.length;
  }
  return pdf;
}

export async function renderTicketPdf(card: TicketCard): Promise<Blob> {
  const canvas = await renderTicketCanvas(card);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
  const base64 = dataUrl.split(",")[1] ?? "";
  const binary = atob(base64);
  const jpeg = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    jpeg[i] = binary.charCodeAt(i);
  }

  const pdf = buildTicketPdf(jpeg, canvas.width, canvas.height);
  return new Blob([pdf.buffer as ArrayBuffer], { type: "application/pdf" });
}

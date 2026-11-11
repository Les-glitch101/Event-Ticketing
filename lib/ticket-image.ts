// US-13. The ticket page draws the QR on screen; this turns the same code and
// details into a PNG the attendee can keep, so a lost connection at the door
// does not mean a lost ticket.
export type TicketCard = {
  eventTitle: string;
  when: string;
  venue: string;
  typeName: string;
  price: string;
  attendeeName: string;
  code: string;
  qr: string;
};

const WIDTH = 720;
const HEIGHT = 1000;

// The code is the ticket's identity, so it is the file name. Anything that is
// not a letter or a digit is dropped rather than replaced, which keeps Windows
// and macOS from disagreeing about the result.
export function ticketFileName(code: string) {
  const safe = code.replace(/[^a-z0-9]/gi, "").toUpperCase();
  return `ticket-${safe || "code"}.png`;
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

export async function renderTicketPng(card: TicketCard): Promise<Blob> {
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

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/png");
  });
  if (!blob) {
    throw new Error("The browser refused to save the ticket image.");
  }
  return blob;
}

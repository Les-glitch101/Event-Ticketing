import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildTicketPdf,
  renderTicketCanvas,
  type TicketCard,
} from "@/lib/ticket-image";

// A JPEG never has to be readable for the container to be correct, so three
// bytes stand in for the image. What matters here is the structure a PDF viewer
// walks: the header, five numbered objects, a byte-accurate cross-reference
// table and the trailer.
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

function text(bytes: Uint8Array) {
  return new TextDecoder("latin1").decode(bytes);
}

describe("ticket PDF (US-13)", () => {
  it("writes a complete single-page PDF", () => {
    const pdf = buildTicketPdf(jpeg);
    const body = text(pdf);

    expect(body.startsWith("%PDF-1.4\n")).toBe(true);
    expect(body.endsWith("%%EOF\n")).toBe(true);
    expect(body).toContain("/Type /Catalog");
    expect(body).toContain("/Type /Page ");
    expect(body).toContain("/MediaBox [0 0 595.28 841.89]");
    expect(body).toContain("/Filter /DCTDecode");
    expect(body).toContain("/Length 4");
    expect(body).toContain("trailer");
    expect(body).toContain("/Size 6 /Root 1 0 R");
  });

  it("points the cross-reference table at the objects it describes", () => {
    const pdf = buildTicketPdf(jpeg);
    const body = text(pdf);

    const startxref = Number(body.match(/startxref\n(\d+)\n/)?.[1]);
    expect(Number.isFinite(startxref)).toBe(true);
    expect(body.slice(startxref, startxref + 4)).toBe("xref");

    const entries = body
      .slice(startxref)
      .split("\n")
      .filter((line) => /^\d{10} \d{5} [nf] $/.test(line));
    expect(entries).toHaveLength(6);

    for (let id = 1; id <= 5; id += 1) {
      const offset = Number(entries[id].slice(0, 10));
      expect(body.slice(offset, offset + `${id} 0 obj`.length)).toBe(
        `${id} 0 obj`,
      );
    }
  });

  it("records the real image size in the stream object", () => {
    const body = text(buildTicketPdf(jpeg, 720, 1000));
    expect(body).toContain("/Width 720 /Height 1000");
    expect(body).toContain("/Length 4 >>\nstream\n");
  });
});

// The canvas and its 2D context are browser objects, so the drawing is checked
// against a recording stand-in: what matters is which lines are drawn and in
// what order, not the pixels.
const card: TicketCard = {
  eventTitle: "Jazz Night at the Lab",
  when: "Sat, 21 Nov, 19:00",
  venue: "The Lab, Braamfontein",
  location: "1 Juta Street, Braamfontein",
  typeName: "Standard",
  price: "R96",
  attendeeName: "Thandi Mokoena",
  code: "TIX7K4M9Q2XR",
  qr: "data:image/png;base64,AAAA",
};

describe("ticket card image (US-13)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function drawnText(card: TicketCard) {
    const drawn: { text: string; y: number }[] = [];
    const context = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 0,
      font: "",
      textAlign: "",
      fillRect() {},
      strokeRect() {},
      measureText: (text: string) => ({ width: text.length * 12 }),
      fillText: (text: string, _x: number, y: number) => {
        drawn.push({ text, y });
      },
      drawImage() {},
    };
    const canvas = { width: 0, height: 0, getContext: () => context };
    vi.stubGlobal("document", { createElement: () => canvas });

    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        this.onload?.();
      }
    }
    vi.stubGlobal("Image", FakeImage);

    await renderTicketCanvas(card);
    return drawn;
  }

  it("draws the street address between the venue and the ticket type", async () => {
    const drawn = await drawnText(card);
    const find = (text: string) => drawn.find((line) => line.text === text);

    const venue = find("The Lab, Braamfontein");
    const location = find("1 Juta Street, Braamfontein");
    const type = find("Standard · R96");

    expect(location).toBeDefined();
    expect(location!.y).toBeGreaterThan(venue!.y);
    expect(location!.y).toBeLessThan(type!.y);
  });

  it("draws no address line for an event without one", async () => {
    const drawn = await drawnText({ ...card, location: null });

    expect(drawn.map((line) => line.text)).not.toContain(
      "1 Juta Street, Braamfontein",
    );
    // The card still carries the venue, so nothing else went missing with it.
    expect(drawn.map((line) => line.text)).toContain("The Lab, Braamfontein");
  });
});

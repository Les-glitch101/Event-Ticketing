import { describe, expect, it } from "vitest";

import { buildTicketPdf } from "@/lib/ticket-image";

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

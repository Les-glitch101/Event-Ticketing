import QRCode from "qrcode";

// US-12: the image carries the ticket code and nothing else. Nothing is encoded
// alongside it (no event id, no attendee name), so a screenshot of the code is
// worth exactly one ticket and no personal detail.
//
// A PNG data URL rather than a client component: the page works with JavaScript
// off, and the browser has nothing to download before it can draw the code.
export function ticketQrDataUrl(code: string) {
  return QRCode.toDataURL(code, {
    errorCorrectionLevel: "M",
    margin: 2,
    width: 640,
    type: "image/png",
  });
}

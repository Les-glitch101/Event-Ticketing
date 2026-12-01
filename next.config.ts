import type { NextConfig } from "next";
import os from "node:os";

// A phone on the same Wi-Fi opens the dev server by the computer's LAN address.
// Next refuses cross-origin dev assets by default, which leaves the page
// rendered but never hydrated: every button on it does nothing. The machine's
// current IPv4 addresses are allowed here, and DEV_ALLOWED_ORIGINS can add more
// (comma separated, no ports).
function devOrigins() {
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((entry) => entry && entry.family === "IPv4" && !entry.internal)
    .map((entry) => entry!.address);

  const extra = (process.env.DEV_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  // Setting this option replaces Next's own trust in "localhost", and that
  // trust does not cover the loopback IP. Opened at http://127.0.0.1 the dev
  // socket is refused, the page is never hydrated, and every button on it does
  // nothing at all. Both loopback spellings are listed so that cannot happen.
  return [...new Set(["127.0.0.1", "[::1]", ...addresses, ...extra])];
}

const isProduction = process.env.NODE_ENV === "production";

// Ticket and profile pages carry personal data. Everything the app loads is
// served from its own origin: QR codes and student-card photos are data URLs,
// the camera stream is a blob, and the check-in page reads the QR from a canvas.
// Dev additionally needs eval for React Refresh and a WebSocket for HMR.
function contentSecurityPolicy() {
  const scriptSrc = ["'self'", "'unsafe-inline'"];
  const connectSrc = ["'self'"];
  if (!isProduction) {
    scriptSrc.push("'unsafe-eval'");
    connectSrc.push("ws:", "wss:");
  }

  return [
    "default-src 'self'",
    `script-src ${scriptSrc.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src ${connectSrc.join(" ")}`,
    "worker-src 'self' blob:",
    // The development server is shown inside the editor's preview panel, which
    // is another origin; only a deployed build refuses to be framed.
    ...(isProduction ? ["frame-ancestors 'none'"] : []),
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

const nextConfig: NextConfig = {
  allowedDevOrigins: devOrigins(),
  // The framework header tells a scanner what the server runs; nothing needs it.
  poweredByHeader: false,
  // Next's development toolbar sits on top of the page and is only useful while
  // building, so it is turned off; nothing else changes.
  devIndicators: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy() },
          { key: "X-Content-Type-Options", value: "nosniff" },
          ...(isProduction
            ? [{ key: "X-Frame-Options", value: "DENY" }]
            : []),
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // The scanner needs the camera for this origin and nothing else does.
          { key: "Permissions-Policy", value: "camera=(self)" },
        ],
      },
    ];
  },
  // A phone photo can be a few megabytes. The student-card form limits the file
  // itself to 4 MB; this leaves room for the multipart form around it.
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
};

export default nextConfig;

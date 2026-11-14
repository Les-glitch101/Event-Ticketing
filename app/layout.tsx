import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Event Ticketing",
  description:
    "Event ticketing with QR check-in: capacity-limited tickets and a single-use scan at the door.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

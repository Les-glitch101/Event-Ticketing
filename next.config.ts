import type { NextConfig } from "next";
import os from "node:os";

// A phone on the same Wi-Fi opens the dev server by the computer's LAN address.
// Next refuses cross-origin dev assets by default, which leaves the page
// rendered but never hydrated: every button on it does nothing. The machine's
// current IPv4 addresses are allowed here, and DEV_ALLOWED_ORIGINS can add more
// (comma separated, no ports).
function lanAddresses() {
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((entry) => entry && entry.family === "IPv4" && !entry.internal)
    .map((entry) => entry!.address);

  const extra = (process.env.DEV_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  return [...new Set([...addresses, ...extra])];
}

const nextConfig: NextConfig = {
  allowedDevOrigins: lanAddresses(),
};

export default nextConfig;

import type { NextConfig } from "next";

// Phones on the same network open the dev server by the PC's LAN address; Next only serves its dev assets to origins listed here.
const headers = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];
// shortcut: no Content-Security-Policy, Next's inline scripts need nonces; add one when the host is fixed.
// The dev-mode badge sits bottom-left, exactly where the desktop + button is, and swallows its clicks.
// Home used to live at /home.
const redirects = async () => [
  { source: "/home", destination: "/", permanent: false },
  { source: "/home/bills/:id", destination: "/bills/:id", permanent: false },
];
const nextConfig: NextConfig = { devIndicators: false, redirects, headers: async () => [{ source: "/:path*", headers }], allowedDevOrigins: ["192.168.*.*", "10.*.*.*", ...Array.from({ length: 16 }, (_, i) => `172.${16 + i}.*.*`)] };
export default nextConfig;

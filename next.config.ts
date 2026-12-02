import type { NextConfig } from "next";

// Phones on the same network open the dev server by the PC's LAN address; Next only serves its dev assets to origins listed here.
const nextConfig: NextConfig = { allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.16.*.*"] };
export default nextConfig;

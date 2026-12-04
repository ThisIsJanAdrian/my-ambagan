import type { Metadata, Viewport } from "next";
import { DM_Mono, Inter, Manrope } from "next/font/google";
import type { ReactNode } from "react";
import { Providers } from "./providers";
import "./globals.css";

// Wise's display face is proprietary; Manrope at 800 is the open stand-in DESIGN.md suggests. Inter carries everything else.
const manrope = Manrope({ subsets: ["latin"], weight: ["800"], variable: "--font-manrope", display: "swap" });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const dmMono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-dm-mono", display: "swap" });

export const metadata: Metadata = { title: "MyAmbagan", description: "Split shared expenses with your group." };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${manrope.variable} ${inter.variable} ${dmMono.variable}`}>
      <body><Providers>{children}</Providers></body>
    </html>
  );
}

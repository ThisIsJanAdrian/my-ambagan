"use client";

import type { ReactNode } from "react";
import { useShell } from "@/app/(app)/shell";
import { Home } from "@/app/(app)/home/home";

/** Home stays mounted underneath the Bill screen (/bills/[id]), so its filters and scroll survive opening a Bill. */
export default function HomeLayout({ children }: { children: ReactNode }) {
  const { ctx } = useShell();
  if (!ctx) return null;
  return (
    <>
      <Home key={ctx.roomId} ctx={ctx} />
      {children}
    </>
  );
}

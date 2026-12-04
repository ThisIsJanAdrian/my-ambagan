"use client";

import { useShell } from "@/app/(app)/shell";
import { LogTab } from "./log-tab";

export default function LogTabPage() {
  const { ctx } = useShell();
  if (!ctx) return null;
  return <LogTab key={ctx.roomId} ctx={ctx} />;
}

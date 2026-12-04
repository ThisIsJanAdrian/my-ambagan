"use client";

import { useShell } from "@/app/(app)/shell";
import { RoomTab } from "./room-tab";

export default function RoomTabPage() {
  const { ctx, onGone } = useShell();
  if (!ctx) return null;
  return <RoomTab key={ctx.roomId} ctx={ctx} onGone={onGone} />;
}

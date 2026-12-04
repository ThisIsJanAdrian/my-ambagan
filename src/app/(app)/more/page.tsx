"use client";

import { useShell } from "@/app/(app)/shell";
import { MoreTab } from "./more-tab";

export default function MorePage() {
  const { username, email, onLoggedOut } = useShell();
  return <MoreTab username={username} email={email} onLoggedOut={onLoggedOut} />;
}

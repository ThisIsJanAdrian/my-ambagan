"use client";

import { useShell } from "@/app/(app)/shell";
import { AccountTab } from "./account-tab";

export default function AccountPage() {
  const { username, email, onLoggedOut } = useShell();
  return <AccountTab username={username} email={email} onLoggedOut={onLoggedOut} />;
}

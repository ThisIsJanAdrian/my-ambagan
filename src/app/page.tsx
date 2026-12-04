"use client";

import { useEffect, useState } from "react";
import { stashInvite } from "@/app/invite";
import { Auth } from "@/app/auth/auth";
import { Shell } from "@/app/shell";
import { UiProvider } from "@/app/ui";

export default function Page() {
  const [username, setUsername] = useState<string | null>(null);
  // Auth and Shell only mount after async work, so the link is held before either looks for it.
  useEffect(stashInvite, []);
  useEffect(() => {
    const root = document.documentElement;
    const key = (e: KeyboardEvent) => e.key === "Tab" && root.setAttribute("data-kbd", "");
    const pointer = () => root.removeAttribute("data-kbd");
    addEventListener("keydown", key);
    addEventListener("pointerdown", pointer);
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("pointerdown", pointer);
    };
  }, []);
  return (
    <UiProvider>
      {username === null ? (
        <Auth onEnter={setUsername} />
      ) : (
        <Shell username={username} onLoggedOut={() => setUsername(null)} />
      )}
    </UiProvider>
  );
}

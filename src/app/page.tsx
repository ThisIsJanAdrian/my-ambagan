"use client";

import { useState } from "react";
import { Auth } from "./auth";
import { Shell } from "./shell";
import { UiProvider } from "./ui";

export default function Page() {
  const [username, setUsername] = useState<string | null>(null);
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

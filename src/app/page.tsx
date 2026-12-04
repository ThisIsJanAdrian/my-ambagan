"use client";

import { useEffect, useState } from "react";
import { stashInvite } from "./invite";
import { Auth } from "./auth";
import { Shell } from "./shell";
import { UiProvider } from "./ui";

export default function Page() {
  const [username, setUsername] = useState<string | null>(null);
  // Auth and Shell only mount after async work, so the link is held before either looks for it.
  useEffect(stashInvite, []);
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

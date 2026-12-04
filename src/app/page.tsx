"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { stashInvite } from "@/app/invite";

/** `/` only forwards: to /home (which sends logged-out visitors on to /login). An old `/?join=<id>` link still works. */
export default function Page() {
  const router = useRouter();
  useEffect(() => {
    stashInvite(new URLSearchParams(window.location.search).get("join"));
    router.replace("/home");
  }, [router]);
  return null;
}

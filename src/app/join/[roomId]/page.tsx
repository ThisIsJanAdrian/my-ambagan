"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { stashInvite } from "@/app/invite";

/** An Invite link: hold the Room ID, then go on to /home. The login screen steps in first if needed, and the join happens once the Account is in. */
export default function JoinPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const router = useRouter();
  useEffect(() => {
    stashInvite(roomId);
    router.replace("/home");
  }, [roomId, router]);
  return null;
}

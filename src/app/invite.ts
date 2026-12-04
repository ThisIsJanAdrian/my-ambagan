import { formatRoomId } from "@/lib/room-id";

const KEY = "ambagan.invite";

/** Hold a Room ID from an Invite link in sessionStorage so it survives login, signup and the emailed code. */
export function stashInvite(raw: string | null) {
  const id = formatRoomId(raw ?? "");
  if (id) sessionStorage.setItem(KEY, id);
}

/** The held Room ID, once: it is cleared as it is read. */
export function takeInvite(): string | null {
  const id = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  return id;
}

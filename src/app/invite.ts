import { formatRoomId } from "@/lib/room-id";

const KEY = "ambagan.invite";

/** On first load, move `?join=<room id>` out of the URL into sessionStorage so it survives login, signup and the emailed code. */
export function stashInvite() {
  const id = formatRoomId(new URLSearchParams(window.location.search).get("join") ?? "");
  if (!id) return;
  sessionStorage.setItem(KEY, id);
  window.history.replaceState(window.history.state, "", window.location.pathname);
}

/** The held Room ID, once: it is cleared as it is read. */
export function takeInvite(): string | null {
  const id = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  return id;
}

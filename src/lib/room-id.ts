/** Room ID as typed or pasted -> `quick-snake-boots-power`: lowercase letters only, at most 20, a dash after every 5. A pasted Invite link yields its Room ID. */
export function formatRoomId(input: string): string {
  const link = /\/join\/([^/?#\s]*)|[?&]join=([^&#\s]*)/.exec(input);
  const linked = link?.[1] ?? link?.[2] ?? input;
  const letters = linked.toLowerCase().replace(/[^a-z]/g, "").slice(0, 20);
  return letters.replace(/(.{5})(?=.)/g, "$1-");
}

/** The Invite link for a Room: it carries only the Room ID. */
export const inviteLink = (origin: string, roomId: string) => `${origin}/join/${roomId}`;

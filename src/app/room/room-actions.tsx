"use client";

import { useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { formatRoomId } from "@/lib/room-id";
import { failure, useUi } from "@/app/ui";
import { ROOM } from "./copy";

/** Create a Room, or join one by its Room ID. Used by the "No Room" screen and the Room switcher. */
export function RoomActions({ onOpen, invite }: { onOpen: (roomId: string, message: string) => void | Promise<void>; invite?: { id: string; error: string } | null }) {
  const { banner } = useUi();
  const [busy, setBusy] = useState(false);
  // A failed Invite link opens the join form with its Room ID and the join error.
  const [joining, setJoining] = useState(Boolean(invite));
  const [joinId, setJoinId] = useState(invite?.id ?? "");
  const [error, setError] = useState(invite?.error ?? "");

  async function create() {
    setBusy(true);
    banner(null);
    const { data, error } = await supabase.rpc("create_room");
    setBusy(false);
    if (error) return banner(failure(error, () => void create()));
    await onOpen(data as string, ROOM.created);
  }

  async function join(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { data, error } = await supabase.rpc("join_room", { p_room_id: joinId });
    setBusy(false);
    if (error) return setError(failure(error).message);
    const result = data?.[0];
    if (result && ["joined", "rejoined", "already_member"].includes(result.outcome)) {
      await onOpen(joinId.trim().toLowerCase(), result.outcome === "already_member" ? ROOM.alreadyIn : ROOM.joined);
    } else {
      setError(result?.message ?? ROOM.joinFailed);
    }
  }

  return (
    <div className="stack">
      <div className="stack-sm">
        <button type="button" className="btn block" disabled={busy} onClick={() => void create()}>Create a room</button>
        <button type="button" className="btn secondary block" aria-expanded={joining} onClick={() => setJoining((j) => !j)}>Join with room ID</button>
      </div>
      {joining && (
        <form onSubmit={join} className="field">
          <label htmlFor="join-room-id">Room ID</label>
          <input
            id="join-room-id"
            className="input mono"
            value={joinId}
            onChange={(e) => setJoinId(formatRoomId(e.target.value))}
            placeholder="quick-snake-boots-power"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "join-error" : undefined}
          />
          {error && <p className="field-error" id="join-error" role="alert">{error}</p>}
          <button type="submit" className="btn" disabled={busy}>Join</button>
        </form>
      )}
    </div>
  );
}

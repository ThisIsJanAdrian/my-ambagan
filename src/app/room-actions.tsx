"use client";

import { useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { failure, useUi } from "./ui";

/** Create a Room, or join one by its Room ID. Used by the "No Room" screen and the Room switcher. */
export function RoomActions({ onOpen }: { onOpen: (roomId: string, message: string) => void | Promise<void> }) {
  const { banner } = useUi();
  const [busy, setBusy] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinId, setJoinId] = useState("");
  const [error, setError] = useState("");

  async function create() {
    setBusy(true);
    banner(null);
    const { data, error } = await supabase.rpc("create_room");
    setBusy(false);
    if (error) return banner(failure(error, () => void create()));
    await onOpen(data as string, "Room created");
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
      await onOpen(joinId.trim().toLowerCase(), result.outcome === "already_member" ? "You are already in this Room" : "Joined the Room");
    } else {
      setError(result?.message ?? "Could not join that Room.");
    }
  }

  return (
    <div className="stack">
      <div className="btn-row">
        <button type="button" className="btn grow" disabled={busy} onClick={() => void create()}>Create a Room</button>
        <button type="button" className="btn secondary grow" aria-expanded={joining} onClick={() => setJoining((j) => !j)}>Join with Room ID</button>
      </div>
      {joining && (
        <form onSubmit={join} className="field">
          <label htmlFor="join-room-id">Room ID</label>
          <input
            id="join-room-id"
            className="input mono"
            value={joinId}
            onChange={(e) => setJoinId(e.target.value)}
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

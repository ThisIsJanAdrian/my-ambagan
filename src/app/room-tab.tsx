"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Chip, ConfirmSheet, failure, Skeleton, useUi, type RoomCtx } from "./ui";

type Member = { account_id: string; is_moderator: boolean; accounts: { username: string } | null };
type Pending =
  | { kind: "promote"; username: string }
  | { kind: "demote" }
  | { kind: "kick"; username: string }
  | { kind: "leave" }
  | { kind: "delete" };

type SheetText = { title: string; body: string; label: string; word?: string };

function sheetText(p: Pending): SheetText {
  switch (p.kind) {
    case "promote":
      return { title: `Promote ${p.username}?`, body: `${p.username} becomes a Moderator. You cannot undo this yourself: only ${p.username} can step down, and the only other way to remove a Moderator is to kick them.`, label: "Promote" };
    case "demote":
      return { title: "Step down as Moderator?", body: "You lose your Moderator powers in this Room. Only the Creator can promote you again.", label: "Demote me" };
    case "kick":
      return { title: `Kick ${p.username}?`, body: `${p.username} is removed from the Room right away. They can rejoin with the Room ID.`, label: "Kick", word: "BYE" };
    case "leave":
      return { title: "Leave this Room?", body: "You stop seeing this Room. You can rejoin with the Room ID.", label: "Leave Room", word: "BYE" };
    case "delete":
      return { title: "Delete this Room?", body: "Everything in it, including the Audit log, is permanently lost for every Member, and any unsettled Shares are lost too. This cannot be undone.", label: "Delete Room", word: "DELETE" };
  }
}

/** The Room: its card, the Members roster with the actions each viewer may use, and Room settings. */
export function RoomTab({ ctx, onGone }: { ctx: RoomCtx; onGone: () => void | Promise<void> }) {
  const { toast, banner } = useUi();
  const { roomId, me, creatorId, refreshKey, refresh } = ctx;
  const [members, setMembers] = useState<Member[] | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("room_members")
      .select("account_id, is_moderator, accounts(username)")
      .eq("room_id", roomId)
      .is("left_at", null)
      .order("joined_at");
    if (error) return banner(failure(error, () => void load()));
    setMembers(data as unknown as Member[]);
  }, [roomId, banner]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const iAmCreator = me === creatorId;
  const iAmModerator = Boolean(members?.find((m) => m.account_id === me)?.is_moderator);

  async function copy() {
    try {
      await navigator.clipboard.writeText(roomId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      banner("Could not copy. Select the Room ID and copy it by hand.");
    }
  }

  /** Run a Room RPC; a rule that blocks it shows as a banner with the reason. */
  async function run(fn: string, args: Record<string, string>, done: string, after: () => void | Promise<void>): Promise<void> {
    banner(null);
    const { error } = await supabase.rpc(fn, args);
    if (error) {
      banner(failure(error, () => void run(fn, args, done, after)));
      return;
    }
    toast(done);
    await after();
  }

  async function confirm(p: Pending) {
    setPending(null);
    if (p.kind === "promote") await run("promote_member", { p_room_id: roomId, p_username: p.username }, `${p.username} is now a Moderator`, refresh);
    else if (p.kind === "demote") await run("demote_self", { p_room_id: roomId }, "You stepped down as Moderator", refresh);
    else if (p.kind === "kick") await run("kick_member", { p_room_id: roomId, p_username: p.username }, `${p.username} was removed`, refresh);
    else if (p.kind === "leave") await run("leave_room", { p_room_id: roomId }, "You left the Room", onGone);
    else await run("delete_room", { p_room_id: roomId }, "Room deleted", onGone);
  }

  const text = pending ? sheetText(pending) : null;

  return (
    <div className="content">
      <section className="card" aria-label="Room">
        <div className="row">
          <span className="mono wrap-any">{roomId}</span>
          <button type="button" className="btn secondary small" onClick={() => void copy()}>{copied ? "Copied" : "Copy"}</button>
        </div>
        <p className="muted small">{members === null ? "…" : `${members.length} ${members.length === 1 ? "Member" : "Members"}`}</p>
      </section>

      <section className="card" aria-labelledby="members-h">
        <h2 id="members-h">Members</h2>
        {members === null ? (
          <Skeleton rows={3} />
        ) : (
          <ul className="list">
            {members.map((m) => {
              const username = m.accounts?.username ?? "unknown";
              const isCreator = m.account_id === creatorId;
              const self = m.account_id === me;
              const canKick = !self && !isCreator && (iAmCreator || (iAmModerator && !m.is_moderator));
              return (
                <li key={m.account_id} className="stack-xs">
                  <span className="row justify-start wrap">
                    <strong className="mono">{username}</strong>
                    {self && <span className="muted small">(you)</span>}
                    {isCreator && <Chip kind="tag">Creator</Chip>}
                    {m.is_moderator && <Chip kind="tag">Moderator</Chip>}
                  </span>
                  <span className="btn-row">
                    {iAmCreator && !isCreator && !m.is_moderator && (
                      <button type="button" className="btn text" aria-label={`Promote ${username}`} onClick={() => setPending({ kind: "promote", username })}>Promote</button>
                    )}
                    {self && m.is_moderator && (
                      <button type="button" className="btn text" aria-label="Demote yourself" onClick={() => setPending({ kind: "demote" })}>Demote</button>
                    )}
                    {canKick && (
                      <button type="button" className="btn text destructive" aria-label={`Kick ${username}`} onClick={() => setPending({ kind: "kick", username })}>Kick</button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="settings-h">
        <h2 id="settings-h">Room settings</h2>
        {iAmCreator ? (
          <button type="button" className="btn destructive" onClick={() => setPending({ kind: "delete" })}>Delete Room</button>
        ) : (
          <button type="button" className="btn destructive" onClick={() => setPending({ kind: "leave" })}>Leave Room</button>
        )}
      </section>

      {pending && text && (
        <ConfirmSheet
          title={text.title}
          body={text.body}
          confirmLabel={text.label}
          word={text.word}
          destructive={pending.kind === "kick" || pending.kind === "leave" || pending.kind === "delete"}
          onCancel={() => setPending(null)}
          onConfirm={() => confirm(pending)}
        />
      )}
    </div>
  );
}

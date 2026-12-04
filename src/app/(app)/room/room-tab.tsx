"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import type { AuditEntry } from "@/lib/events";
import { Timeline } from "@/app/(app)/log/timeline";
import { Chip, ConfirmSheet, failure, Icon, Sheet, Skeleton, stamp, useCopy, useUi, type RoomCtx } from "@/app/ui";
import { ROOM } from "./copy";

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
      return { title: ROOM.promoteTitle(p.username), body: ROOM.promoteBody(p.username), label: "Promote" };
    case "demote":
      return { title: ROOM.demoteTitle, body: ROOM.demoteBody, label: "Demote me" };
    case "kick":
      return { title: ROOM.kickTitle(p.username), body: ROOM.kickBody(p.username), label: "Kick", word: "BYE" };
    case "leave":
      return { title: ROOM.leaveTitle, body: ROOM.leaveBody, label: "Leave Room", word: "BYE" };
    case "delete":
      return { title: ROOM.deleteTitle, body: ROOM.deleteBody, label: "Delete Room", word: "DELETE" };
  }
}

/** The Room: its card (name, Room ID, Room actions) and the Members card with each Member's own Audit log. */
export function RoomTab({ ctx, onGone }: { ctx: RoomCtx; onGone: () => void | Promise<void> }) {
  const { toast, banner } = useUi();
  const { roomId, me, creatorId, roomName, refreshKey, refresh, reloadRooms } = ctx;
  const [members, setMembers] = useState<Member[] | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [openMember, setOpenMember] = useState<string | null>(null);
  const [log, setLog] = useState<AuditEntry[] | null>(null);

  const load = useCallback(async (): Promise<Member[] | null> => {
    const { data, error } = await supabase
      .from("room_members")
      .select("account_id, is_moderator, accounts(username)")
      .eq("room_id", roomId)
      .is("left_at", null)
      .order("joined_at");
    if (error) {
      banner(failure(error, () => void load()));
      return null;
    }
    setMembers(data as unknown as Member[]);
    return data as unknown as Member[];
  }, [roomId, banner]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  // A Member's log is the Room's Audit log narrowed to them, so fetch it once one is opened.
  useEffect(() => {
    if (!openMember) return;
    let cancelled = false;
    void supabase.rpc("room_audit_log", { p_room_id: roomId }).then(({ data, error }) => {
      if (cancelled) return;
      if (error) return banner(failure(error));
      setLog(data as AuditEntry[]);
    });
    return () => {
      cancelled = true;
    };
  }, [openMember, roomId, refreshKey, banner]);

  const iAmCreator = me === creatorId;
  const iAmModerator = Boolean(members?.find((m) => m.account_id === me)?.is_moderator);

  const { copyId, copyLink } = useCopy(roomId);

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

  /**
   * Check the rules BEFORE the confirmation, so nobody types BYE just to be told no. Reads fresh data, and for
   * Leave and Kick asks the database whether unsettled Shares block it. Only an allowed action opens its prompt.
   */
  async function ask(p: Pending) {
    banner(null);
    setMenuFor(null);
    if (p.kind === "delete") return setPending(p);
    const rows = await load();
    if (!rows) return;
    const target = "username" in p ? rows.find((m) => m.accounts?.username === p.username) : undefined;
    if (p.kind === "promote" && (!target || target.is_moderator)) {
      return banner(ROOM.promoteStale);
    }
    if (p.kind === "demote" && !rows.find((m) => m.account_id === me)?.is_moderator) {
      return banner(ROOM.demoteStale);
    }
    if (p.kind === "kick" || p.kind === "leave") {
      if (p.kind === "kick" && !target) return banner(ROOM.kickStale);
      const { data, error } = p.kind === "kick"
        ? await supabase.rpc("kick_blocker", { p_room_id: roomId, p_username: p.username })
        : await supabase.rpc("leave_blocker", { p_room_id: roomId });
      if (error) return banner(failure(error));
      if (data) {
        return banner(p.kind === "leave" ? ROOM.leaveBlocked : ROOM.kickBlocked(p.username));
      }
    }
    setPending(p);
  }

  async function confirm(p: Pending) {
    setPending(null);
    if (p.kind === "promote") await run("promote_member", { p_room_id: roomId, p_username: p.username }, ROOM.promoted(p.username), refresh);
    else if (p.kind === "demote") await run("demote_self", { p_room_id: roomId }, ROOM.demoted, refresh);
    else if (p.kind === "kick") await run("kick_member", { p_room_id: roomId, p_username: p.username }, ROOM.kicked(p.username), refresh);
    else if (p.kind === "leave") await run("leave_room", { p_room_id: roomId }, ROOM.left, onGone);
    else await run("delete_room", { p_room_id: roomId }, ROOM.deleted, onGone);
  }

  const text = pending ? sheetText(pending) : null;
  // Names can repeat across Rooms, so the default is the Room ID, which is always unique.
  const displayName = roomName ?? roomId;

  return (
    <div className="content">
      <section className="card" aria-labelledby="room-name">
        <div className="stack-sm">
          <h2 id="room-name" className={`step-4${roomName ? "" : " mono"}`}>{displayName}</h2>
          <button type="button" className="chip-btn" aria-label="Copy Room ID" onClick={() => void copyId()}>
            <span className="chip tag mono">
              {roomId}
              <Icon name="copy" />
            </span>
          </button>
        </div>
        <div className="stack-sm">
          <button type="button" className="btn secondary block" onClick={() => void copyLink()}>Copy link</button>
        </div>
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
              const canPromote = iAmCreator && !isCreator && !m.is_moderator;
              const canDemote = self && m.is_moderator;
              const canKick = !self && !isCreator && (iAmCreator || (iAmModerator && !m.is_moderator));
              const open = openMember === m.account_id;
              const entries = (log ?? []).filter((e) => e.actor_username === username || e.target_username === username);
              return (
                <li key={m.account_id}>
                  <div className="member-row">
                    <button type="button" className="member-main" aria-expanded={open} onClick={() => setOpenMember(open ? null : m.account_id)}>
                      <strong className="mono">{username}</strong>
                      {self && <span className="muted small">(you)</span>}
                      {isCreator && <Chip kind="tag">Creator</Chip>}
                      {m.is_moderator && <Chip kind="tag">Moderator</Chip>}
                    </button>
                    {(canPromote || canDemote || canKick) && (
                      <div className="menu-wrap">
                        <button type="button" className="icon-btn" aria-label={`Actions for ${username}`} aria-haspopup="menu" aria-expanded={menuFor === m.account_id} onClick={() => setMenuFor(menuFor === m.account_id ? null : m.account_id)}>
                          <Icon name="kebab" />
                        </button>
                        {menuFor === m.account_id && (
                          <>
                            <div className="menu-scrim" onClick={() => setMenuFor(null)} />
                            <div className="menu" role="menu">
                              {canPromote && <button type="button" role="menuitem" className="btn text" aria-label={`Promote ${username}`} onClick={() => void ask({ kind: "promote", username })}>Promote</button>}
                              {canDemote && <button type="button" role="menuitem" className="btn text" aria-label="Demote yourself" onClick={() => void ask({ kind: "demote" })}>Demote</button>}
                              {canKick && <button type="button" role="menuitem" className="btn text destructive" aria-label={`Kick ${username}`} onClick={() => void ask({ kind: "kick", username })}>Kick</button>}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  {open && (
                    <div className="member-log" aria-label={`Audit log for ${username}`} role="region">
                      {log === null ? <Skeleton rows={2} /> : entries.length === 0 ? <p className="muted small">{ROOM.nothingRecorded(username)}</p> : <Timeline entries={entries} when={stamp} />}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="danger-h">
        <h2 id="danger-h">Danger zone</h2>
        <div className="stack-sm">
          {iAmCreator && <button type="button" className="btn secondary block" onClick={() => setRenaming(true)}>Rename room</button>}
          {(iAmCreator || iAmModerator) && <button type="button" className="btn secondary block" disabled title={ROOM.lockSoon}>Lock room</button>}
          {iAmCreator ? (
            <button type="button" className="btn destructive block" onClick={() => void ask({ kind: "delete" })}>Delete room</button>
          ) : (
            <button type="button" className="btn destructive block" onClick={() => void ask({ kind: "leave" })}>Leave room</button>
          )}
        </div>
      </section>

      {renaming && (
        <RenameSheet
          roomId={roomId}
          current={roomName ?? ""}
                    onClose={() => setRenaming(false)}
          onRenamed={async () => {
            setRenaming(false);
            toast(ROOM.renamed);
            await reloadRooms();
            refresh();
          }}
        />
      )}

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

/** Give the Room a name, or clear it to go back to the default. The Room ID never changes. */
function RenameSheet({ roomId, current, onClose, onRenamed }: {
  roomId: string;
  current: string;
  onClose: () => void;
  onRenamed: () => void | Promise<void>;
}) {
  const [name, setName] = useState(current);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await supabase.rpc("rename_room", { p_room_id: roomId, p_name: name });
    setBusy(false);
    if (error) return setError(failure(error).message);
    await onRenamed();
  }

  return (
    <Sheet title="Rename Room" onClose={onClose}>
      <form onSubmit={save} className="stack">
        <div className="field">
          <label htmlFor="room-name-input">Room name</label>
          <input
            id="room-name-input"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            aria-describedby="room-name-hint"
          />
          <p className="muted small" id="room-name-hint">{ROOM.renameHint}</p>
          {error && <p className="field-error" role="alert">{error}</p>}
        </div>
        <div className="btn-row">
          <button type="button" className="btn secondary grow" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn grow" disabled={busy}>Save</button>
        </div>
      </form>
    </Sheet>
  );
}

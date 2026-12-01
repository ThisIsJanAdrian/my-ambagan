"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { AuditLog } from "./audit-log";
import { Members } from "./members";
import { BillsPanel } from "./bills-panel";
import { PostBill } from "./post-bill";
import { AwaitingConfirmation, SettledShares, VoidedBills, useShareAction } from "./settlement";
import { Summary } from "./summary";

const link = { background: "none", border: 0, padding: 0, color: "#06c", cursor: "pointer", font: "inherit" } as const;
const menuItem = { display: "block", width: "100%", padding: 12, fontSize: 16, textAlign: "left", background: "none", border: 0, borderBottom: "1px solid #ddd", cursor: "pointer" } as const;

const PULL_PX = 80;

type View = "room" | "members" | "audit" | "post" | "settled";
type Share = { id: number; payer_username: string; title: string; amount: number; status: string; rejected: boolean };

/** The place that is the Room: its ID, the viewer's role, a menu of Room-level actions, and (later) the feed. */
export function Room({ roomId, creatorId, me, onBack, onKicked }: {
  roomId: string;
  creatorId: string;
  me: string;
  onBack: () => void;
  onKicked: () => void;
}) {
  const [view, setView] = useState<View>("room");
  const [menuOpen, setMenuOpen] = useState(false);
  const [isModerator, setIsModerator] = useState(false);
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shares, setShares] = useState<Share[] | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const left = useRef(false);
  const pullFrom = useRef<number | null>(null);
  const settle = useShareAction(() => refresh());

  const iAmCreator = me === creatorId;

  // Membership check: reads only my own row, and sends me home if it is gone (kicked while the Room is open).
  const check = useCallback(async () => {
    if (!me) return;
    const { data, error } = await supabase
      .from("room_members")
      .select("is_moderator")
      .eq("room_id", roomId)
      .eq("account_id", me)
      .maybeSingle();
    if (error) return;
    if (!data && !left.current) return onKicked();
    if (!data) return;
    setIsModerator(data.is_moderator);
  }, [roomId, me, onKicked]);

  const loadShares = useCallback(async () => {
    const { data, error } = await supabase.rpc("my_shares", { p_room_id: roomId });
    if (!error) setShares(data as Share[]);
  }, [roomId]);

  // The feed refetches on open, when the tab regains focus and on pull-to-refresh. No live subscriptions.
  const refresh = useCallback(() => {
    void check();
    void loadShares();
    setRefreshKey((k) => k + 1);
  }, [check, loadShares]);

  useEffect(() => {
    refresh();
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const onTouchStart = (e: React.TouchEvent) => {
    pullFrom.current = window.scrollY <= 0 ? e.touches[0].clientY : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const from = pullFrom.current;
    pullFrom.current = null;
    if (from !== null && e.changedTouches[0].clientY - from > PULL_PX) refresh();
  };

  async function copy() {
    try {
      await navigator.clipboard.writeText(roomId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setMessage("Could not copy; select the Room ID and copy it by hand.");
    }
  }

  async function leave() {
    if (!window.confirm("Leave this Room? You can rejoin with the Room ID.")) return;
    setBusy(true);
    setMessage("");
    const { error } = await supabase.rpc("leave_room", { p_room_id: roomId });
    setBusy(false);
    if (error) return setMessage(error.message);
    left.current = true;
    onBack();
  }

  async function deleteRoom() {
    if (!window.confirm("Delete this Room? Everything in it, including the Audit log, will be permanently lost for every Member. Any unsettled Shares (money still owed between Members) will be lost too. This cannot be undone.")) return;
    setBusy(true);
    setMessage("");
    const { error } = await supabase.rpc("delete_room", { p_room_id: roomId });
    setBusy(false);
    if (error) return setMessage(error.message);
    left.current = true;
    onBack();
  }

  function open(next: View) {
    setMenuOpen(false);
    setView(next);
  }

  const backToRoom = () => {
    setView("room");
    refresh();
  };

  if (view === "members") return <Members roomId={roomId} creatorId={creatorId} me={me} onBack={backToRoom} />;
  if (view === "post") return <PostBill roomId={roomId} me={me} onBack={backToRoom} onPosted={backToRoom} />;
  if (view === "audit") return <AuditLog roomId={roomId} onBack={backToRoom} />;
  if (view === "settled") {
    return (
      <section>
        <button type="button" onClick={backToRoom} style={link}>← Back to Room</button>
        <h1>Settled</h1>
        <SettledShares roomId={roomId} />
        <VoidedBills roomId={roomId} />
      </section>
    );
  }

  const activeShares = shares?.filter((s) => s.status !== "settled");
  const role = iAmCreator ? "Creator" : isModerator ? "Moderator" : "Member";

  return (
    <section onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <button type="button" onClick={onBack} style={link}>
        ← Back to Rooms
      </button>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, position: "relative" }}>
        <h1 style={{ fontSize: 20, wordBreak: "break-all" }}>{roomId}</h1>
        <button type="button" aria-label="Room menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)} style={{ fontSize: 24, padding: "4px 12px", marginTop: 16 }}>
          ⋯
        </button>
        {menuOpen && (
          <div role="menu" style={{ position: "absolute", right: 0, top: "100%", background: "#fff", border: "1px solid #ddd", minWidth: 180, zIndex: 1 }}>
            <button role="menuitem" type="button" style={menuItem} onClick={() => open("members")}>Members</button>
            <button role="menuitem" type="button" style={menuItem} onClick={() => open("settled")}>Settled</button>
            <button role="menuitem" type="button" style={menuItem} onClick={() => open("audit")}>Audit log</button>
            {iAmCreator && (
              <button role="menuitem" type="button" style={{ ...menuItem, color: "#b00020" }} disabled={busy} onClick={() => { setMenuOpen(false); void deleteRoom(); }}>
                Delete Room
              </button>
            )}
            {!iAmCreator && (
              <button role="menuitem" type="button" style={{ ...menuItem, color: "#b00020" }} disabled={busy} onClick={() => { setMenuOpen(false); void leave(); }}>
                Leave
              </button>
            )}
          </div>
        )}
      </div>
      <p>
        <button type="button" onClick={copy}>{copied ? "Copied" : "Copy Room ID"}</button>
        <small style={{ marginLeft: 8 }}>You are {role === "Member" ? "a regular Member" : `the ${role}`}</small>
      </p>
      {message && <p role="alert" style={{ color: "#b00020" }}>{message}</p>}
      <p>
        <button type="button" onClick={() => setView("post")} style={{ fontSize: 16, padding: "8px 16px" }}>Post a Bill</button>
      </p>
      <Summary roomId={roomId} refreshKey={refreshKey} />
      <AwaitingConfirmation roomId={roomId} refreshKey={refreshKey} onChanged={refresh} />
      <BillsPanel roomId={roomId} refreshKey={refreshKey} onChanged={refresh} />
      {settle.message && <p role="alert" style={{ color: "#b00020" }}>{settle.message}</p>}
      {/* Feed: your active Shares for now (Settled ones live under Settled). */}
      <div data-slot="feed">
        {activeShares?.length ? (
          <ul style={{ listStyle: "none", padding: 0 }}>
            {activeShares.map((s) => (
              <li key={s.id} style={{ padding: "12px 0", borderBottom: "1px solid #ddd" }}>
                <div>You owe <strong>{s.payer_username}</strong> ₱{s.amount} for {s.title}</div>
                <small>{s.status === "marked_paid" ? "Marked paid, waiting for confirmation" : s.rejected ? "Unpaid (your payment was rejected)" : "Unpaid"}</small>
                {s.status === "unpaid" && (
                  <div>
                    <button type="button" disabled={settle.busy} onClick={() => void settle.run("mark_share_paid", s.id)}>
                      I paid ₱{s.amount}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p style={{ padding: "32px 0", textAlign: "center", color: "#666" }}>Nothing posted yet</p>
        )}
      </div>
    </section>
  );
}

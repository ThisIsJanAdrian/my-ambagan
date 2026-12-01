"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Awaiting = { id: number; debtor_username: string; title: string; amount: number };
type Voided = { id: number; payer_username: string; title: string; amount: number };
type Settled = { id: number; payer_username: string; debtor_username: string; title: string; amount: number };

/** Run a settlement RPC on a Share, surfacing a refusal and reloading afterwards. */
export function useShareAction(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function run(fn: "mark_share_paid" | "confirm_share_paid" | "reject_share_paid", shareId: number) {
    setBusy(true);
    setMessage("");
    const { error } = await supabase.rpc(fn, { p_share_id: shareId });
    setBusy(false);
    if (error) setMessage(error.message);
    onDone();
  }
  return { busy, message, run };
}

/** Marked-paid Shares waiting for the viewer, as Payer, to confirm or reject. Kept apart from the feed. */
export function AwaitingConfirmation({ roomId, refreshKey, onChanged }: { roomId: string; refreshKey: number; onChanged: () => void }) {
  const [items, setItems] = useState<Awaiting[]>([]);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("awaiting_confirmation", { p_room_id: roomId });
    if (!error) setItems(data as Awaiting[]);
  }, [roomId]);
  useEffect(() => {
    void load();
  }, [load, refreshKey]);
  const { busy, message, run } = useShareAction(onChanged);

  if (!items.length && !message) return null;
  return (
    <div data-slot="awaiting-confirmation">
      <h2 style={{ fontSize: 16 }}>Awaiting your confirmation</h2>
      {message && <p role="alert" style={{ color: "#b00020" }}>{message}</p>}
      <ul style={{ listStyle: "none", padding: 0 }}>
        {items.map((s) => (
          <li key={s.id} style={{ padding: "12px 0", borderBottom: "1px solid #ddd" }}>
            <div><strong>{s.debtor_username}</strong> says they paid you ₱{s.amount} for {s.title}</div>
            <button type="button" disabled={busy} onClick={() => void run("confirm_share_paid", s.id)}>Confirm received</button>{" "}
            <button type="button" disabled={busy} onClick={() => void run("reject_share_paid", s.id)}>Reject</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Settled Shares the viewer paid or was paid: out of the active feed, still reachable here. */
export function SettledShares({ roomId }: { roomId: string }) {
  const [items, setItems] = useState<Settled[]>([]);
  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("settled_shares", { p_room_id: roomId }).then(({ data, error }) => {
      if (!cancelled && !error) setItems(data as Settled[]);
    });
    return () => {
      cancelled = true;
    };
  }, [roomId]);
  return (
    <div data-slot="settled-shares">
      <h2 style={{ fontSize: 16 }}>Settled</h2>
      {!items.length && <p style={{ color: "#666" }}>Nothing settled yet</p>}
      <ul style={{ listStyle: "none", padding: 0 }}>
        {items.map((s) => (
          <li key={s.id} style={{ padding: "12px 0", borderBottom: "1px solid #ddd" }}>
            <strong>{s.debtor_username}</strong> paid <strong>{s.payer_username}</strong> ₱{s.amount} for {s.title}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Voided Bills the viewer posted or owed a Share on: they stay visible here as Voided. */
export function VoidedBills({ roomId }: { roomId: string }) {
  const [items, setItems] = useState<Voided[]>([]);
  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("voided_bills", { p_room_id: roomId }).then(({ data, error }) => {
      if (!cancelled && !error) setItems(data as Voided[]);
    });
    return () => {
      cancelled = true;
    };
  }, [roomId]);
  return (
    <div data-slot="voided">
      <h2 style={{ fontSize: 16 }}>Voided</h2>
      {!items.length && <p style={{ color: "#666" }}>Nothing voided</p>}
      <ul style={{ listStyle: "none", padding: 0 }}>
        {items.map((b) => (
          <li key={b.id} style={{ padding: "12px 0", borderBottom: "1px solid #ddd" }}>
            <strong>{b.payer_username}</strong> paid ₱{b.amount} for {b.title} <small>(Voided)</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

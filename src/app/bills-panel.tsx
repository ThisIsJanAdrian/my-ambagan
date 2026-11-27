"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { EditableBill } from "./post-bill";

const POLL_MS = 5000;

type Split = { username: string; amount: number }[];
type Pending = { id: number; payer_username: string; title: string; description: string | null; amount: number; shares: Split };
type Mine = { id: number; title: string; description: string | null; amount: number; status: string; reject_note: string | null; shares: Split };

/**
 * Bill approval in the Room: the Creator or a Moderator sees the Pending Bills to approve or reject;
 * every Payer sees their own Pending and Rejected Bills, and can edit or withdraw a Pending one.
 */
export function BillsPanel({ roomId, canApprove, onEdit }: { roomId: string; canApprove: boolean; onEdit: (bill: EditableBill) => void }) {
  const [pending, setPending] = useState<Pending[]>([]);
  const [mine, setMine] = useState<Mine[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const own = await supabase.rpc("my_bills", { p_room_id: roomId });
    if (!own.error) setMine(own.data as Mine[]);
    if (canApprove) {
      const queue = await supabase.rpc("pending_bills", { p_room_id: roomId });
      if (!queue.error) setPending(queue.data as Pending[]);
    } else {
      setPending([]);
    }
  }, [roomId, canApprove]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function act(call: PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    setMessage("");
    const { error } = await call;
    setBusy(false);
    if (error) setMessage(error.message);
    await load();
  }

  const approve = (id: number) => act(supabase.rpc("approve_bill", { p_bill_id: id }));
  const reject = (id: number) => {
    const note = window.prompt("Why is this Bill rejected? (optional note for the Payer)");
    if (note === null) return;
    return act(supabase.rpc("reject_bill", { p_bill_id: id, p_note: note.trim() === "" ? null : note }));
  };
  const withdraw = (id: number) => {
    if (!window.confirm("Withdraw this Bill?")) return;
    return act(supabase.rpc("withdraw_bill", { p_bill_id: id }));
  };

  if (!pending.length && !mine.length && !message) return null;

  return (
    <div data-slot="bills">
      {message && <p role="alert" style={{ color: "#b00020" }}>{message}</p>}
      {pending.length > 0 && (
        <>
          <h2 style={{ fontSize: 16 }}>Awaiting your approval</h2>
          <ul style={{ listStyle: "none", padding: 0 }}>
            {pending.map((b) => (
              <li key={b.id} style={{ padding: "12px 0", borderBottom: "1px solid #ddd" }}>
                <div><strong>{b.payer_username}</strong> paid ₱{b.amount} for {b.title}</div>
                {b.description && <small>{b.description}</small>}
                <div><small>{b.shares.map((s) => `${s.username} ₱${s.amount}`).join(", ")}</small></div>
                <button type="button" disabled={busy} onClick={() => void approve(b.id)}>Approve</button>{" "}
                <button type="button" disabled={busy} onClick={() => void reject(b.id)}>Reject</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {mine.length > 0 && (
        <>
          <h2 style={{ fontSize: 16 }}>Your Bills awaiting a decision</h2>
          <ul style={{ listStyle: "none", padding: 0 }}>
            {mine.map((b) => (
              <li key={b.id} style={{ padding: "12px 0", borderBottom: "1px solid #ddd" }}>
                <div>{b.title}: ₱{b.amount} — <strong>{b.status === "pending" ? "Pending approval" : "Rejected"}</strong></div>
                {b.status === "rejected" && <div role="note" style={{ color: "#b00020" }}>{b.reject_note ? `Note: ${b.reject_note}` : "No note was given."} Post a corrected Bill.</div>}
                {b.status === "pending" && (
                  <>
                    <button type="button" disabled={busy} onClick={() => onEdit({ id: b.id, title: b.title, description: b.description, amount: b.amount, shares: b.shares })}>Edit</button>{" "}
                    <button type="button" disabled={busy} onClick={() => void withdraw(b.id)}>Withdraw</button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

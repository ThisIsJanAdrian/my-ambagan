"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

const POLL_MS = 5000;

type Voidable = { id: number; payer_username: string; title: string; amount: number };

/** The live Bills the viewer may void: their own, or every Bill for the Creator or a Moderator. */
export function BillsPanel({ roomId }: { roomId: string }) {
  const [bills, setBills] = useState<Voidable[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("voidable_bills", { p_room_id: roomId });
    if (!error) setBills(data as Voidable[]);
  }, [roomId]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function voidBill(bill: Voidable) {
    if (!window.confirm(`Void "${bill.title}"? Everyone's Shares for it are cancelled.`)) return;
    setBusy(true);
    setMessage("");
    const { error } = await supabase.rpc("void_bill", { p_bill_id: bill.id });
    setBusy(false);
    if (error) setMessage(error.message);
    await load();
  }

  if (!bills.length && !message) return null;

  return (
    <div data-slot="bills">
      {message && <p role="alert" style={{ color: "#b00020" }}>{message}</p>}
      <h2 style={{ fontSize: 16 }}>Bills you can void</h2>
      <ul style={{ listStyle: "none", padding: 0 }}>
        {bills.map((b) => (
          <li key={b.id} style={{ padding: "12px 0", borderBottom: "1px solid #ddd", display: "flex", justifyContent: "space-between", gap: 8 }}>
            <span><strong>{b.payer_username}</strong> paid ₱{b.amount} for {b.title}</span>
            <button type="button" disabled={busy} onClick={() => void voidBill(b)}>Void</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

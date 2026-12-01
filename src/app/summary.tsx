"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Balance = { username: string; owed_to_me: number; i_owe: number; net: number };

/** What the viewer is owed and owes in this Room, with an expandable per-person net. Display-only: settlement stays per Share. */
export function Summary({ roomId, refreshKey }: { roomId: string; refreshKey: number }) {
  const [balances, setBalances] = useState<Balance[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("room_balances", { p_room_id: roomId }).then(({ data, error }) => {
      if (!cancelled && !error) setBalances(data as Balance[]);
    });
    return () => {
      cancelled = true;
    };
  }, [roomId, refreshKey]);

  const owedToMe = balances.reduce((sum, b) => sum + b.owed_to_me, 0);
  const iOwe = balances.reduce((sum, b) => sum + b.i_owe, 0);

  return (
    <div data-slot="summary" style={{ border: "1px solid #ddd", borderRadius: 8, padding: 12, margin: "12px 0" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <div>Owed to you<br /><strong style={{ fontSize: 20 }}>₱{owedToMe}</strong></div>
        <div style={{ textAlign: "right" }}>You owe<br /><strong style={{ fontSize: 20 }}>₱{iOwe}</strong></div>
      </div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={{ marginTop: 8 }}>
        {open ? "Hide details" : "Show details"}
      </button>
      {open && (
        <div>
          {balances.length === 0 && <p style={{ color: "#666" }}>You are all square.</p>}
          <ul style={{ listStyle: "none", padding: 0 }}>
            {balances.map((b) => (
              <li key={b.username} style={{ padding: "8px 0", borderBottom: "1px solid #eee" }}>
                {b.net > 0 && <><strong>{b.username}</strong> owes you ₱{b.net}</>}
                {b.net < 0 && <>You owe <strong>{b.username}</strong> ₱{-b.net}</>}
                {b.net === 0 && <>You and <strong>{b.username}</strong> are even</>}
                <br />
                <small>They owe you ₱{b.owed_to_me} · you owe them ₱{b.i_owe}</small>
              </li>
            ))}
          </ul>
          <small>Totals add up what each person owes you and what you owe each person, before netting.</small>
        </div>
      )}
    </div>
  );
}

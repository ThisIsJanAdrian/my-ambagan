"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { assignLeftover, equalSplit } from "@/lib/split";

const link = { background: "none", border: 0, padding: 0, color: "#06c", cursor: "pointer", font: "inherit" } as const;

/** Post a Bill: title, optional description, amount, and a checklist of the Members who owe the Payer. */
export function PostBill({ roomId, me, onBack, onPosted }: { roomId: string; me: string; onBack: () => void; onPosted: () => void }) {
  const [usernames, setUsernames] = useState<string[] | null>(null);
  const [payer, setPayer] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [amountText, setAmountText] = useState("");
  const [included, setIncluded] = useState<Record<string, boolean>>({});
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const [edited, setEdited] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  // The checklist is the Members present right now, all ticked, the Payer included.
  useEffect(() => {
    let cancelled = false;
    void supabase
      .from("room_members")
      .select("account_id, accounts(username)")
      .eq("room_id", roomId)
      .is("left_at", null)
      .order("joined_at")
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) return setMessage(error.message);
        const rows = data as unknown as { account_id: string; accounts: { username: string } | null }[];
        const names = rows.map((r) => r.accounts?.username ?? "").filter(Boolean);
        setUsernames(names);
        setPayer(rows.find((r) => r.account_id === me)?.accounts?.username ?? "");
        setIncluded(Object.fromEntries(names.map((n) => [n, true])));
      });
    return () => {
      cancelled = true;
    };
  }, [roomId, me]);

  const total = /^\d+$/.test(amountText.trim()) ? Number(amountText.trim()) : 0;
  const ticked = (usernames ?? []).filter((n) => included[n]);

  // Until the Payer edits an amount, the split stays the default equal one.
  const shown = edited ? amounts : equalSplit(total, ticked, payer);
  const amountOf = (n: string) => (included[n] ? shown[n] ?? 0 : 0);
  const sum = ticked.reduce((acc, n) => acc + amountOf(n), 0);
  const leftover = total - sum;

  function toggle(name: string) {
    const next = { ...included, [name]: !included[name] };
    setIncluded(next);
    setEdited(false);
  }

  function edit(name: string, text: string) {
    const value = /^\d+$/.test(text) ? Number(text) : 0;
    setAmounts({ ...shown, [name]: value });
    setEdited(true);
  }

  function giveLeftover(name: string) {
    setAmounts(assignLeftover(total, shown, name));
    setEdited(true);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setMessage("");
    if (total <= 0) return setMessage("Enter a positive whole number of pesos.");
    if (leftover !== 0) return setMessage(`The amounts add up to ${sum}, not the total of ${total}.`);
    setBusy(true);
    const shares = ticked.map((username) => ({ username, amount: amountOf(username) }));
    const { error } = await supabase.rpc("post_bill", {
      p_room_id: roomId,
      p_title: title,
      p_description: description.trim() === "" ? null : description,
      p_amount: total,
      p_shares: shares,
    });
    setBusy(false);
    if (error) return setMessage(error.message);
    onPosted();
  }

  return (
    <section>
      <button type="button" onClick={onBack} style={link}>← Back to Room</button>
      <h1>Post a Bill</h1>
      <form onSubmit={submit}>
        <p>
          <label>Title<br />
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} required style={{ width: "100%", fontSize: 16 }} />
          </label>
        </p>
        <p>
          <label>Description (optional)<br />
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={2} style={{ width: "100%", fontSize: 16 }} />
          </label>
        </p>
        <p>
          <label>Amount paid (whole pesos)<br />
            <input value={amountText} onChange={(e) => { setAmountText(e.target.value); setEdited(false); }} inputMode="numeric" pattern="[0-9]*" required style={{ width: "100%", fontSize: 16 }} />
          </label>
        </p>
        <h2 style={{ fontSize: 16 }}>Who is splitting this?</h2>
        {usernames === null && !message && <p>Loading…</p>}
        <ul style={{ listStyle: "none", padding: 0 }}>
          {usernames?.map((name) => (
            <li key={name} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 0", borderBottom: "1px solid #ddd" }}>
              <input id={`m-${name}`} type="checkbox" checked={Boolean(included[name])} onChange={() => toggle(name)} />
              <label htmlFor={`m-${name}`} style={{ flex: 1 }}>{name}{name === payer ? " (you, the Payer)" : ""}</label>
              <input
                aria-label={`Amount for ${name}`}
                value={included[name] ? String(amountOf(name)) : ""}
                disabled={!included[name]}
                onChange={(e) => edit(name, e.target.value)}
                inputMode="numeric"
                style={{ width: 90, fontSize: 16 }}
              />
              {included[name] && leftover !== 0 && (
                <button type="button" onClick={() => giveLeftover(name)} title="Put the leftover on this Member">Leftover here</button>
              )}
            </li>
          ))}
        </ul>
        <p role="status" style={{ color: leftover === 0 ? "#060" : "#b00020" }}>
          {leftover === 0 ? "Amounts add up." : leftover > 0 ? `${leftover} left to assign.` : `${-leftover} over the total.`}
        </p>
        {message && <p role="alert" style={{ color: "#b00020" }}>{message}</p>}
        <button type="submit" disabled={busy || usernames === null} style={{ fontSize: 16, padding: "8px 16px" }}>Post Bill</button>
      </form>
    </section>
  );
}

"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { splitAmounts } from "@/lib/split";
import { failure, peso, Screen, Skeleton, useUi } from "./ui";

/** Post a Bill: Title, Total, and the Members splitting it. Opened by the + as a full screen. */
export function PostBill({ roomId, me, onClose, onPosted }: { roomId: string; me: string; onClose: () => void; onPosted: () => void }) {
  const { banner } = useUi();
  const [usernames, setUsernames] = useState<string[] | null>(null);
  const [payer, setPayer] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [amountText, setAmountText] = useState("");
  const [included, setIncluded] = useState<Record<string, boolean>>({});
  // Amounts the Payer typed; they survive ticking, unticking and changing the total.
  const [edited, setEdited] = useState<Record<string, number>>({});
  const [splitError, setSplitError] = useState("");
  const [busy, setBusy] = useState(false);
  const posting = useRef(false); // state updates after a render, so a fast double-tap needs a ref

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
        if (error) return banner(failure(error));
        const rows = data as unknown as { account_id: string; accounts: { username: string } | null }[];
        const names = rows.map((r) => r.accounts?.username ?? "").filter(Boolean);
        setUsernames(names);
        setPayer(rows.find((r) => r.account_id === me)?.accounts?.username ?? "");
        setIncluded(Object.fromEntries(names.map((n) => [n, true])));
      });
    return () => {
      cancelled = true;
    };
  }, [roomId, me, banner]);

  const total = /^\d{1,9}$/.test(amountText.trim()) ? Number(amountText.trim()) : 0;
  const ticked = (usernames ?? []).filter((n) => included[n]);
  const amounts = splitAmounts({ total, ticked, payer, edited });
  // The Payer's own portion counts toward the total whether or not they are ticked.
  const owing = payer && !ticked.includes(payer) ? [...ticked, payer] : ticked;
  const sum = owing.reduce((acc, n) => acc + (amounts[n] ?? 0), 0);
  const remaining = total - sum;
  // A ticked non-Payer Member must owe something; the server rejects the whole Bill otherwise.
  const zeroTicked = total === 0 ? [] : ticked.filter((n) => n !== payer && (amounts[n] ?? 0) <= 0);
  // Say why Post is disabled instead of leaving it silently greyed out.
  const totalInvalid = amountText.trim() !== "" && total === 0;
  const noOtherMember = usernames !== null && total > 0 && !ticked.some((n) => n !== payer);
  const ready = title.trim() !== "" && total > 0 && remaining === 0 && zeroTicked.length === 0 && ticked.some((n) => n !== payer) && usernames !== null && !busy;

  function edit(name: string, text: string) {
    if (text !== "" && !/^\d+$/.test(text)) return setSplitError("Amounts are whole pesos: digits only.");
    setSplitError("");
    setEdited({ ...edited, [name]: text === "" ? 0 : Number(text) });
  }

  async function post() {
    if (posting.current) return;
    posting.current = true;
    setBusy(true);
    setSplitError("");
    banner(null);
    const shares = owing.map((username) => ({ username, amount: amounts[username] ?? 0 })).filter((x) => x.amount > 0 || x.username !== payer);
    const { error } = await supabase.rpc("post_bill", {
      p_room_id: roomId,
      p_title: title.trim(),
      p_description: description.trim() === "" ? null : description,
      p_amount: total,
      p_shares: shares,
    });
    posting.current = false;
    setBusy(false);
    if (!error) return onPosted();
    const f = failure(error, () => void post());
    if (f.retry) banner(f);
    else setSplitError(f.message);
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) void post();
  };

  const remainingText = remaining === 0 ? `${peso(0)} remaining` : remaining > 0 ? `${peso(remaining)} remaining` : `${peso(-remaining)} over the total`;

  return (
    <Screen title="Post a Bill" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="content pad-end">
          <div className="field">
            <label htmlFor="bill-title">Title</label>
            <input id="bill-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} autoComplete="off" required />
          </div>

          <div className="field">
            <label htmlFor="bill-total">Total</label>
            <div className="amount-wrap">
              <span className="prefix" aria-hidden="true">₱</span>
              <input id="bill-total" className="input amount-input" value={amountText} onChange={(e) => setAmountText(e.target.value)} maxLength={9} inputMode="numeric" pattern="[0-9]*" autoComplete="off" required aria-invalid={totalInvalid ? true : undefined} aria-describedby={totalInvalid ? "total-error" : undefined} />
            </div>
            {totalInvalid && <p className="field-error" id="total-error" role="alert">Enter the total as a positive whole number of pesos: digits only, no commas or decimals.</p>}
          </div>

          <fieldset className="card flat">
            <legend className="label legend">Split between</legend>
            {usernames === null ? (
              <Skeleton rows={2} />
            ) : (
              <ul>
                {usernames.map((name) => {
                  const isPayer = name === payer;
                  return (
                    <li key={name} className="split-row">
                      <input id={`m-${name}`} type="checkbox" checked={Boolean(included[name])} onChange={() => setIncluded({ ...included, [name]: !included[name] })} aria-label={`Include ${name}`} />
                      <label htmlFor={`m-${name}`}>{name}{isPayer ? " (you, the Payer)" : ""}</label>
                      <input
                        className="input"
                        aria-label={`Amount for ${name}`}
                        value={String(amounts[name] ?? 0)}
                        disabled={!included[name] && !isPayer}
                        onChange={(e) => edit(name, e.target.value)}
                        inputMode="numeric"
                      />
                    </li>
                  );
                })}
              </ul>
            )}
            <p role="status" className={`strong ${remaining === 0 ? "pos" : "neg"}`}>{remainingText}</p>
            {noOtherMember && <p className="field-error" role="status">Tick at least one other Member to split with.</p>}
            {zeroTicked.length > 0 && <p className="field-error" role="status">No amount yet for {zeroTicked.join(", ")}. Untick them or give them an amount.</p>}
            {splitError && <p className="field-error" role="alert">{splitError}</p>}
          </fieldset>

          <div className="field">
            <label htmlFor="bill-description">Description (optional)</label>
            <textarea id="bill-description" className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={2} />
          </div>
        </div>
        <div className="sticky-action">
          <button type="submit" className="btn block" disabled={!ready}>Post</button>
        </div>
      </form>
    </Screen>
  );
}

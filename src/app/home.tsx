"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { BillDetail } from "./bill-detail";
import { BILL_STATUS, Chip, ConfirmSheet, groupByDate, Icon, peso, Screen, Skeleton, failure, useUi, useWide, type RoomCtx } from "./ui";

type Balance = { username: string; owed_to_me: number; i_owe: number; net: number };
type MyShare = { id: number; payer_username: string; title: string; amount: number; status: string; rejected: boolean };
type Awaiting = { id: number; debtor_username: string; title: string; amount: number };
type Bill = {
  id: number; title: string; amount: number; payer_username: string; created_at: string; voided: boolean;
  share_count: number; settled_count: number; status: string;
  i_am_payer: boolean; owed_to_me: number; i_owe: number; my_share_settled: boolean | null;
};

/** On desktop the Needs your action card shows this many; the rest sit behind "See all". */
const MAX_TASKS = 3;

type Filter = "active" | "settled" | "voided";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "settled", label: "Settled" },
  { id: "voided", label: "Voided" },
];

const inFilter = (b: Bill, f: Filter) =>
  f === "voided" ? b.status === "voided" : f === "settled" ? b.status === "settled" : b.status === "open" || b.status === "awaiting_confirmation";

/** Home: what you are owed and owe, what needs you now, and the Room's Bills. */
export function Home({ ctx }: { ctx: RoomCtx }) {
  const { toast, banner } = useUi();
  const { roomId, refreshKey, refresh } = ctx;
  const [balances, setBalances] = useState<Balance[] | null>(null);
  const [shares, setShares] = useState<MyShare[] | null>(null);
  const [awaiting, setAwaiting] = useState<Awaiting[] | null>(null);
  const [bills, setBills] = useState<Bill[] | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const wide = useWide();
  const [details, setDetails] = useState(false);
  const [allTasks, setAllTasks] = useState(false);
  const [filter, setFilter] = useState<Filter>("active");
  const [mineOnly, setMineOnly] = useState(false);
  const [openBill, setOpenBill] = useState<number | null>(null);
  const [rejecting, setRejecting] = useState<Awaiting | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      supabase.rpc("room_balances", { p_room_id: roomId }),
      supabase.rpc("my_shares", { p_room_id: roomId }),
      supabase.rpc("awaiting_confirmation", { p_room_id: roomId }),
      supabase.rpc("room_bills", { p_room_id: roomId }),
    ]).then(([b, s, a, r]) => {
      if (cancelled) return;
      const failed = [b, s, a, r].find((x) => x.error);
      if (failed?.error) return banner(failure(failed.error, refresh));
      setBalances(b.data as Balance[]);
      setShares(s.data as MyShare[]);
      setAwaiting(a.data as Awaiting[]);
      setBills(r.data as Bill[]);
      setUpdatedAt(Date.now());
      setNow(Date.now());
    });
    return () => {
      cancelled = true;
    };
  }, [roomId, refreshKey, banner, refresh]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const act = useCallback(async (fn: "mark_share_paid" | "confirm_share_paid" | "reject_share_paid", shareId: number, done: string) => {
    setBusy(true);
    banner(null);
    const { error } = await supabase.rpc(fn, { p_share_id: shareId });
    setBusy(false);
    if (error) banner(failure(error, () => void act(fn, shareId, done)));
    else toast(done);
    refresh();
  }, [banner, toast, refresh]);

  /** Make sure the payment still waits for me before asking, so a stale Reject is explained up front. */
  async function askReject(a: Awaiting) {
    banner(null);
    const { data, error } = await supabase.rpc("awaiting_confirmation", { p_room_id: roomId });
    if (error) return banner(failure(error));
    if (!(data as Awaiting[]).some((x) => x.id === a.id)) {
      banner("That payment is no longer waiting for your confirmation. The list has been refreshed.");
      return refresh();
    }
    setRejecting(a);
  }

  const loading = !balances || !shares || !awaiting || !bills;
  const owedToMe = (balances ?? []).reduce((sum, b) => sum + b.owed_to_me, 0);
  const iOwe = (balances ?? []).reduce((sum, b) => sum + b.i_owe, 0);
  const net = owedToMe - iOwe;

  const toPay = (shares ?? []).filter((s) => s.status === "unpaid");
  const tasks = toPay.length + (awaiting ?? []).length;

  const taskItems = [
    ...toPay.map((sh) => (
      <li key={`s${sh.id}`} className="row">
        <span>
          You owe <strong>{sh.payer_username}</strong> {peso(sh.amount)} for {sh.title}
          {sh.rejected && <><br /><span className="muted small">Your last payment was rejected</span></>}
        </span>
        <button type="button" className="btn small" disabled={busy} aria-label={`Mark paid ${peso(sh.amount)} to ${sh.payer_username} for ${sh.title}`} onClick={() => void act("mark_share_paid", sh.id, "Marked paid")}>
          Mark paid
        </button>
      </li>
    )),
    ...(awaiting ?? []).map((a) => (
      <li key={`a${a.id}`} className="stack-sm">
        <span><strong>{a.debtor_username}</strong> says they paid you {peso(a.amount)} for {a.title}</span>
        <span className="btn-row">
          <button type="button" className="btn small" disabled={busy} aria-label={`Confirm ${a.debtor_username}’s ${peso(a.amount)} for ${a.title}`} onClick={() => void act("confirm_share_paid", a.id, "Payment confirmed")}>
            Confirm
          </button>
          <button type="button" className="btn secondary small" disabled={busy} aria-label={`Reject ${a.debtor_username}’s ${peso(a.amount)} for ${a.title}`} onClick={() => void askReject(a)}>
            Reject
          </button>
        </span>
      </li>
    )),
  ];

  const visible = (bills ?? []).filter((b) => inFilter(b, filter) && (!mineOnly || b.i_am_payer || b.my_share_settled !== null));
  const minutes = updatedAt === null ? 0 : Math.floor((now - updatedAt) / 60_000);

  return (
    <div className="content wide home-grid">
      <div className="home-left">
      <div className="row">
        <p className="muted small" role="status">
          {updatedAt === null ? "Loading…" : minutes < 1 ? "Updated just now" : `Updated ${minutes} min ago`}
        </p>
        <button type="button" className="icon-btn" aria-label="Refresh" onClick={refresh}><Icon name="refresh" /></button>
      </div>

      {loading ? (
        <Skeleton rows={4} />
      ) : (
        <>
          <section className="card" aria-label="Summary">
            <div className="summary-grid">
              <div><span className="muted small">You’re owed</span><span className="big pos">{peso(owedToMe)}</span></div>
              <div className="center"><span className="muted small">You owe</span><span className="big">{peso(iOwe)}</span></div>
              <div className="end">
                <span className="muted small">Net</span>
                <span className={`big ${net > 0 ? "pos" : net < 0 ? "neg" : ""}`}>{net > 0 ? "+" : net < 0 ? "−" : ""}{peso(Math.abs(net))}</span>
              </div>
            </div>
            <button type="button" className="btn text start flush" aria-expanded={details} onClick={() => setDetails((d) => !d)}>
              {details ? "Hide details" : "Show details"}
            </button>
            {details && (
              <div>
                {balances.length === 0 && <p className="muted">You are all square.</p>}
                <ul className="list">
                  {balances.map((b) => (
                    <li key={b.username}>
                      {b.net > 0 && <><strong>{b.username}</strong> owes you {peso(b.net)}</>}
                      {b.net < 0 && <>You owe <strong>{b.username}</strong> {peso(-b.net)}</>}
                      {b.net === 0 && <>You and <strong>{b.username}</strong> are even</>}
                      <br />
                      <span className="muted small">They owe you {peso(b.owed_to_me)} · you owe them {peso(b.i_owe)}</span>
                    </li>
                  ))}
                </ul>
                <p className="muted small">Totals add up what each person owes you and what you owe each person, before netting.</p>
              </div>
            )}
          </section>

          {/* A phone hides this when empty and lists everything; desktop keeps a placeholder and shows a few, with See all. */}
          {(tasks > 0 || wide) && (
            <section className="card" aria-labelledby="needs-action">
              <h2 id="needs-action">Needs your action{tasks > 0 ? ` (${tasks})` : ""}</h2>
              {tasks === 0 ? (
                <p className="muted">Nothing needs your action right now.</p>
              ) : (
                <ul className="list">{taskItems.slice(0, wide ? MAX_TASKS : taskItems.length)}</ul>
              )}
              {wide && tasks > MAX_TASKS && (
                <button type="button" className="btn secondary" onClick={() => setAllTasks(true)}>See all ({tasks})</button>
              )}
            </section>
          )}

        </>
        )}
      </div>

      <div className="home-right">
        {!loading && (
        <>
          <section aria-label="Bills" className="stack">
            <div className="filters" role="group" aria-label="Filter Bills">
              {FILTERS.map((f) => (
                <button key={f.id} type="button" className="filter" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>
              ))}
              <button type="button" className="filter" aria-pressed={mineOnly} onClick={() => setMineOnly((m) => !m)}>Involving me</button>
            </div>

            {visible.length === 0 ? (
              <p className="empty">
                {(bills ?? []).length === 0 ? "No Bills yet. Tap + to post the first one." : "No Bills match these filters."}
              </p>
            ) : (
              groupByDate(visible).map((g) => (
                <div key={g.heading} className="card tight">
                  <h3 className="heading-date flush">{g.heading}</h3>
                  <ul className="list">
                    {g.rows.map((b) => <BillRow key={b.id} bill={b} onOpen={() => setOpenBill(b.id)} />)}
                  </ul>
                </div>
              ))
            )}
          </section>
        </>
        )}
      </div>

      {allTasks && (
        <Screen title="Needs your action" onClose={() => setAllTasks(false)} back inShell>
          <div className="content pad-end">
            {tasks === 0 ? <p className="empty">Nothing needs your action right now.</p> : <section className="card"><ul className="list">{taskItems}</ul></section>}
          </div>
        </Screen>
      )}

      {openBill !== null && (
        <BillDetail
          billId={openBill}
          ctx={ctx}
          onClose={() => setOpenBill(null)}
          onVoided={() => {
            setOpenBill(null);
            toast("Bill voided");
            refresh();
          }}
        />
      )}

      {rejecting && (
        <ConfirmSheet
          title="Reject this payment?"
          body={`${rejecting.debtor_username}’s payment of ${peso(rejecting.amount)} for ${rejecting.title} goes back to Unpaid. They can mark it paid again.`}
          confirmLabel="Reject"
          onCancel={() => setRejecting(null)}
          onConfirm={async () => {
            const target = rejecting;
            setRejecting(null);
            await act("reject_share_paid", target.id, "Payment rejected");
          }}
        />
      )}
    </div>
  );
}

function BillRow({ bill: b, onOpen }: { bill: Bill; onOpen: () => void }) {
  const status = BILL_STATUS[b.status] ?? { label: b.status };
  const involved = b.i_am_payer || b.my_share_settled !== null;
  let position: React.ReactNode = null;
  if (!b.voided) {
    if (b.i_am_payer && b.owed_to_me > 0) position = <span className="pos">+{peso(b.owed_to_me)}</span>;
    else if (b.i_owe > 0) position = <span>−{peso(b.i_owe)}</span>;
    else if (b.my_share_settled === true) position = <span className="muted">Paid</span>;
  }
  return (
    <li>
      <button type="button" className={`bill${involved ? "" : " dim"}${b.voided ? " voided" : ""}`} onClick={onOpen}>
        <span className="left">
          <span className="title-line">
            <strong>{b.title}</strong>
            <strong className="total">{peso(b.amount)}</strong>
          </span>
          <span className="muted small">{b.payer_username} paid · {b.settled_count} of {b.share_count} settled</span>
          <span><Chip kind={status.kind}>{status.label}</Chip></span>
        </span>
        <span className="pos-col">{position}</span>
      </button>
    </li>
  );
}

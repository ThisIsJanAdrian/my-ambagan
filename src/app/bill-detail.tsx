"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Timeline } from "./timeline";
import { BILL_STATUS, Chip, ConfirmSheet, failure, peso, SHARE_STATUS, Screen, Skeleton, stamp, useUi, type RoomCtx } from "./ui";

type Line = {
  bill_id: number; title: string; description: string | null; amount: number; payer_username: string; created_at: string;
  status: string; voided: boolean; share_id: number; debtor_username: string; share_amount: number; share_status: string; rejected: boolean;
};
type Event = { id: number; event_type: string; actor_username: string; target_username: string | null; created_at: string };

/** One Bill: header, a Share per Member, and the Bill's own event timeline. Void is offered only to those allowed. */
export function BillDetail({ billId, ctx, onClose, onVoided }: { billId: number; ctx: RoomCtx; onClose: () => void; onVoided: () => void }) {
  const { banner, toast } = useUi();
  const [lines, setLines] = useState<Line[] | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [canVoid, setCanVoid] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [missing, setMissing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [settling, setSettling] = useState<Line | null>(null);
  const [rejecting, setRejecting] = useState<Line | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      supabase.rpc("bill_detail", { p_bill_id: billId }),
      supabase.rpc("bill_events", { p_bill_id: billId }),
      supabase.rpc("voidable_bills", { p_room_id: ctx.roomId }),
    ]).then(([d, e, v]) => {
      if (cancelled) return;
      const failed = [d, e, v].find((x) => x.error);
      if (failed?.error) {
        // A failed fetch is not a missing Bill: say so and offer Retry.
        setLoadFailed(true);
        return banner(failure(failed.error)); // the inline Retry is the one way to try again
      }
      setLoadFailed(false);
      setMissing(!(d.data as Line[]).length);
      setLines(d.data as Line[]);
      setEvents(e.data as Event[]);
      setCanVoid((v.data as { id: number }[]).some((b) => b.id === billId));
    });
    return () => {
      cancelled = true;
    };
  }, [billId, ctx.roomId, ctx.refreshKey, banner]);

  async function voidBill() {
    const { error } = await supabase.rpc("void_bill", { p_bill_id: billId });
    setConfirming(false);
    if (error) return banner(failure(error));
    onVoided();
  }

  /** Check the Bill can still be voided before asking anyone to type VOID. */
  async function askVoid() {
    banner(null);
    const { data, error } = await supabase.rpc("voidable_bills", { p_room_id: ctx.roomId });
    if (error) return banner(failure(error));
    if (!(data as { id: number }[]).some((b) => b.id === billId)) {
      setCanVoid(false);
      return banner("This Bill can no longer be voided: one of its Shares is already Settled, or you no longer have permission.");
    }
    setConfirming(true);
  }

  /** The Payer confirms a Marked-paid Share: one tap, no dialog. */
  async function confirmPaid(l: Line) {
    setBusy(true);
    banner(null);
    const { error } = await supabase.rpc("confirm_share_paid", { p_share_id: l.share_id });
    setBusy(false);
    if (error) banner(failure(error));
    else toast("Payment confirmed");
    ctx.refresh();
  }

  /** The Payer settles an Unpaid Share themselves. Re-check it is still Unpaid before asking, so a stale tap is explained up front. */
  async function askSettle(l: Line) {
    banner(null);
    const { data, error } = await supabase.rpc("bill_detail", { p_bill_id: billId });
    if (error) return banner(failure(error));
    if (!(data as Line[]).some((x) => x.share_id === l.share_id && x.share_status === "unpaid")) {
      banner(`${l.debtor_username}'s Share is no longer Unpaid. The Bill has been refreshed.`);
      return ctx.refresh();
    }
    setSettling(l);
  }

  /** Re-check the payment is still waiting for the Payer before asking to reject it. */
  async function askReject(l: Line) {
    banner(null);
    const { data, error } = await supabase.rpc("bill_detail", { p_bill_id: billId });
    if (error) return banner(failure(error));
    if (!(data as Line[]).some((x) => x.share_id === l.share_id && x.share_status === "marked_paid")) {
      banner(`${l.debtor_username}'s payment is no longer waiting for your confirmation. The Bill has been refreshed.`);
      return ctx.refresh();
    }
    setRejecting(l);
  }

  async function reject(l: Line) {
    setRejecting(null);
    setBusy(true);
    banner(null);
    const { error } = await supabase.rpc("reject_share_paid", { p_share_id: l.share_id });
    setBusy(false);
    if (error) banner(failure(error));
    else toast("Payment rejected");
    ctx.refresh();
  }

  async function settle(l: Line) {
    setSettling(null);
    setBusy(true);
    banner(null);
    const { error } = await supabase.rpc("settle_share", { p_share_id: l.share_id });
    setBusy(false);
    if (error) banner(failure(error));
    else toast(`${l.debtor_username}'s Share marked settled`);
    ctx.refresh();
  }

  const head = lines?.[0];
  const iAmPayer = head?.payer_username === ctx.myUsername;
  const status = head ? BILL_STATUS[head.status] ?? { label: head.status } : null;

  return (
    <Screen title="Bill" onClose={onClose} back inShell>
      <div className="content pad-end">
        {!head ? (
          loadFailed ? <p className="empty">Could not load this Bill. <button type="button" className="btn text" onClick={ctx.refresh}>Retry</button></p>
          : missing ? <p className="empty">This Bill is not available.</p> : <Skeleton rows={3} />
        ) : (
          <>
            <section className="card">
              <div className="row items-start">
                <h2 className="step-4">{head.title}</h2>
                <span className={`big${head.voided ? " muted strike" : ""}`}>{peso(head.amount)}</span>
              </div>
              <p className="muted small">Paid by <strong>{head.payer_username}</strong> · <span className="mono">{stamp(head.created_at)}</span></p>
              {head.description && <p>{head.description}</p>}
              {status && <div><Chip kind={status.kind}>{status.label}</Chip></div>}
              {canVoid && (
                <button type="button" className="btn text destructive start flush" onClick={() => void askVoid()}>
                  Void this Bill
                </button>
              )}
            </section>

            <section className="card" aria-labelledby="shares-h">
              <h2 id="shares-h">Shares</h2>
              <ul className="list">
                {lines!.map((l) => {
                  const s = SHARE_STATUS[l.share_status] ?? { label: l.share_status };
                  return (
                    <li key={l.share_id} className="row">
                      <span><strong>{l.debtor_username}</strong> <span className="muted">{peso(l.share_amount)}</span></span>
                      <span className="btn-row">
                        <Chip kind={s.kind}>{l.rejected ? "Unpaid (rejected)" : s.label}</Chip>
                        {iAmPayer && l.share_status === "unpaid" && (
                          <button type="button" className="btn small" disabled={busy} aria-label={`Mark ${l.debtor_username}'s Share settled`} onClick={() => void askSettle(l)}>
                            Mark settled
                          </button>
                        )}
                        {iAmPayer && l.share_status === "marked_paid" && (
                          <button type="button" className="btn small" disabled={busy} aria-label={`Confirm ${l.debtor_username}'s payment`} onClick={() => void confirmPaid(l)}>
                            Confirm
                          </button>
                        )}
                        {iAmPayer && l.share_status === "marked_paid" && (
                          <button type="button" className="btn secondary small" disabled={busy} aria-label={`Reject ${l.debtor_username}'s payment`} onClick={() => void askReject(l)}>
                            Reject
                          </button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="card" aria-labelledby="events-h">
              <h2 id="events-h">Audit log</h2>
              <Timeline entries={events.map((e) => ({ ...e, bill_title: null }))} when={stamp} bill={false} />
            </section>
          </>
        )}
      </div>

      {rejecting && (
        <ConfirmSheet
          title="Reject this payment?"
          body={`${rejecting.debtor_username}'s payment of ${peso(rejecting.share_amount)} for “${head?.title}” goes back to Unpaid. They can mark it paid again.`}
          confirmLabel="Reject"
          onCancel={() => setRejecting(null)}
          onConfirm={() => reject(rejecting)}
        />
      )}

      {settling && (
        <ConfirmSheet
          title={`Mark ${settling.debtor_username}'s Share settled?`}
          body={`You are confirming you received ${peso(settling.share_amount)} from ${settling.debtor_username} for “${head?.title}”. It is recorded in the Audit log, cannot be undone, and this Bill can no longer be voided.`}
          confirmLabel="Mark settled"
          onCancel={() => setSettling(null)}
          onConfirm={() => settle(settling)}
        />
      )}

      {confirming && head && (
        <ConfirmSheet
          title="Void this Bill?"
          body={`“${head.title}” and every unsettled Share on it are cancelled for everyone. It stays visible as Voided and this is recorded in the Audit log.`}
          confirmLabel="Void Bill"
          word="VOID"
          destructive
          onCancel={() => setConfirming(false)}
          onConfirm={voidBill}
        />
      )}
    </Screen>
  );
}

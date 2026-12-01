"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { describe, eventTint } from "@/lib/events";
import { BILL_STATUS, Chip, ConfirmSheet, failure, peso, SHARE_STATUS, Screen, Skeleton, useUi, type RoomCtx } from "./ui";

type Line = {
  bill_id: number; title: string; description: string | null; amount: number; payer_username: string; created_at: string;
  status: string; voided: boolean; share_id: number; debtor_username: string; share_amount: number; share_status: string; rejected: boolean;
};
type Event = { id: number; event_type: string; actor_username: string; target_username: string | null; created_at: string };

const stamp = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
};

/** One Bill: header, a Share per Member, and the Bill's own event timeline. Void is offered only to those allowed. */
export function BillDetail({ billId, ctx, onClose, onVoided }: { billId: number; ctx: RoomCtx; onClose: () => void; onVoided: () => void }) {
  const { banner } = useUi();
  const [lines, setLines] = useState<Line[] | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [canVoid, setCanVoid] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      supabase.rpc("bill_detail", { p_bill_id: billId }),
      supabase.rpc("bill_events", { p_bill_id: billId }),
      supabase.rpc("voidable_bills", { p_room_id: ctx.roomId }),
    ]).then(([d, e, v]) => {
      if (cancelled) return;
      const failed = [d, e, v].find((x) => x.error);
      if (failed?.error) { setMissing(true); return banner(failure(failed.error)); }
      if (!(d.data as Line[]).length) setMissing(true);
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

  const head = lines?.[0];
  const status = head ? BILL_STATUS[head.status] ?? { label: head.status } : null;

  return (
    <Screen title="Bill" onClose={onClose} back>
      <div className="content pad-end">
        {!head ? (
          missing ? <p className="empty">This Bill is not available.</p> : <Skeleton rows={3} />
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
                      <span><Chip kind={s.kind}>{l.rejected ? "Unpaid (rejected)" : s.label}</Chip></span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="card" aria-labelledby="events-h">
              <h2 id="events-h">Audit log</h2>
              <ul className="list timeline">
                {events.map((ev) => (
                  <li key={ev.id}>
                    <span className={`dot ${eventTint(ev.event_type)}`} aria-hidden="true" />
                    <span>
                      {describe({ ...ev, bill_title: null }, { bill: false })}
                      <br />
                      <span className="mono muted tiny">{stamp(ev.created_at)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>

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

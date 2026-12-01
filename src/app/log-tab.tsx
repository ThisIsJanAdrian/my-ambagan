"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { describe, eventGroup, eventTint, type AuditEntry, type EventGroup } from "@/lib/events";
import { clock, failure, groupByDate, Skeleton, useUi, type RoomCtx } from "./ui";

type Filter = "all" | EventGroup;
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "bills", label: "Bills" },
  { id: "payments", label: "Payments" },
  { id: "members", label: "Members" },
];

/** The Room's whole Audit log as a read-only timeline, newest first, shown exactly as recorded. */
export function LogTab({ ctx }: { ctx: RoomCtx }) {
  const { banner } = useUi();
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("room_audit_log", { p_room_id: ctx.roomId }).then(({ data, error }) => {
      if (cancelled) return;
      if (error) return banner(failure(error, ctx.refresh));
      setEntries(data as AuditEntry[]);
    });
    return () => {
      cancelled = true;
    };
  }, [ctx.roomId, ctx.refreshKey, ctx.refresh, banner]);

  const shown = (entries ?? []).filter((e) => filter === "all" || eventGroup(e.event_type) === filter);

  return (
    <div className="content">
      <div className="filters" role="group" aria-label="Filter the log">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className="filter" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>
        ))}
      </div>
      {entries === null ? (
        <Skeleton rows={5} />
      ) : shown.length === 0 ? (
        <p className="empty">{entries.length === 0 ? "Nothing has happened in this Room yet." : "Nothing here for this filter."}</p>
      ) : (
        groupByDate(shown).map((g) => (
          <section key={g.heading} className="card" aria-label={g.heading}>
            <h2 className="heading-date flush">{g.heading}</h2>
            <ul className="list timeline">
              {g.rows.map((e) => (
                <li key={e.id}>
                  <span className={`dot ${eventTint(e.event_type)}`} aria-hidden="true" />
                  <span>
                    {describe(e)}
                    <br />
                    <span className="mono muted tiny">{clock(e.created_at)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

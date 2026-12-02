"use client";

import { describe, eventTint, type AuditEntry } from "@/lib/events";

/** Audit entries as a timeline: a coloured dot, one plain-language line, and a monospace time. Shown exactly as recorded. */
export function Timeline({ entries, when, bill = true }: { entries: AuditEntry[]; when: (iso: string) => string; bill?: boolean }) {
  return (
    <ul className="list timeline">
      {entries.map((e) => (
        <li key={e.id}>
          <span className={`dot tint-${eventTint(e.event_type)}`} aria-hidden="true" />
          <span>
            {describe(e, { bill })}
            <br />
            <span className="mono muted tiny">{when(e.created_at)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

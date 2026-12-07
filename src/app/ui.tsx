"use client";

import { createPortal } from "react-dom";
import { inviteLink } from "@/lib/room-id";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { SHARED } from "@/app/copy";

/* ---------- Icons (inline, decorative: the button that holds one carries the name) ---------- */

const paths: Record<string, ReactNode> = {
  home: <path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10" />,
  room: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 11a3 3 0 100-6M21 20c0-2.6-1.6-4.8-4-5.7" />
    </>
  ),
  log: <path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7" />,
  account: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  chevron: <path d="M6 9l6 6 6-6" />,
  copy: <path d="M9 9h11v11H9zM5 15H4V4h11v1" />,
  link: <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  refresh: <path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7" />,
  back: <path d="M15 5l-7 7 7 7" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />,
  kebab: <path d="M12 5h.01M12 12h.01M12 19h.01" strokeWidth="4" />,
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {paths[name]}
    </svg>
  );
}

/** The brand mark: a coin dropping into an alkansya. Decorative, the name sits next to it.
 *  Full colour: yellow face, amber rim (same as the logo files in docs/brand), body --mark-body so it flips on dark.
 *  `mono`: one colour in the text colour (ink on light, white on dark), with the coin as a knocked-out ring, for the nav. */
export function Mark({ className = "", mono = false }: { className?: string; mono?: boolean }) {
  const body = "M38 168A90 62 0 1 1 218 168A90 62 0 1 1 38 168ZM98 133A5 5 0 0 0 98 143H158A5 5 0 0 0 158 133Z";
  return (
    <svg className={`mark ${className}`} viewBox="38 16 180 214" aria-hidden="true" focusable="false">
      {mono ? (
        <>
          <path fill="currentColor" d="M92 52a36 36 0 1 1 72 0a36 36 0 1 1 -72 0ZM96.5 52a31.5 31.5 0 1 0 63 0a31.5 31.5 0 1 0 -63 0ZM100 52a28 28 0 1 1 56 0a28 28 0 1 1 -56 0Z" />
          <path fill="currentColor" d={body} />
        </>
      ) : (
        <>
          <path className="mark-rim" d="M92 52a36 36 0 1 1 72 0a36 36 0 1 1 -72 0Z" />
          <path className="mark-coin" d="M98 52a30 30 0 1 1 60 0a30 30 0 1 1 -60 0Z" />
          <path className="mark-body" d={body} />
        </>
      )}
    </svg>
  );
}

/** True from 48rem up: the desktop layout (side nav, two-column Home). */
export function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(min-width: 48rem)");
    const on = () => setWide(q.matches);
    on();
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return wide;
}

/* ---------- Money, dates, errors ---------- */

const PESO = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 0 });
export const peso = (n: number) => `₱${PESO.format(n)}`;

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "Today", "Yesterday", otherwise a date such as "3 Dec 2026". */
export function dateHeading(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const diff = Math.round((startOfDay(now) - startOfDay(d)) / DAY);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** A date and time, e.g. "3 Dec 2026 14:05". */
export const stamp = (iso: string) => `${new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} ${new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;

export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** Group rows (already sorted newest first) under date headings. */
export function groupByDate<T extends { created_at: string }>(rows: T[]): { heading: string; rows: T[] }[] {
  const groups: { heading: string; rows: T[] }[] = [];
  for (const row of rows) {
    const heading = dateHeading(row.created_at);
    const last = groups[groups.length - 1];
    if (last?.heading === heading) last.rows.push(row);
    else groups.push({ heading, rows: [row] });
  }
  return groups;
}

// Errors our own database rules raise on purpose are written for people; anything else is not.
const READABLE = new Set(["22023", "23505", "23514", "28000", "42501", "42704", "P0001"]);

export type Failure = { message: string; retry?: () => void };

// Postgres raises some of the same codes itself (row-level security, check and unique constraints) with text no one should read.
const INTERNAL = /violates (row-level security|check constraint|unique constraint|foreign key constraint|not-null constraint)|new row .* violates|duplicate key value/i;

/** Show database text only when it was written for people; anything unexpected becomes a retryable "Something went wrong". */
export function failure(error: { message: string; code?: string }, retry?: () => void): Failure {
  return READABLE.has(error.code ?? "") && !INTERNAL.test(error.message) ? { message: error.message } : { message: SHARED.somethingWrong, retry };
}

/* ---------- Toast and banner ---------- */

type Ui = { toast: (message: string) => void; banner: (f: Failure | string | null) => void };
const UiContext = createContext<Ui>({ toast: () => {}, banner: () => {} });
export const useUi = () => useContext(UiContext);

/** Success toasts (about 3 seconds, above the bottom bar) and the blocking banner that stays until dismissed. */
export function UiProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState("");
  const [bannerState, setBanner] = useState<Failure | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const toast = useCallback((m: string) => {
    setMessage(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(""), 3000);
  }, []);
  const banner = useCallback((f: Failure | string | null) => setBanner(typeof f === "string" ? { message: f } : f), []);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <UiContext.Provider value={{ toast, banner }}>
      {children}
      <div className="toast-rail" aria-live="polite">
        {bannerState && (
          <div className="banner" role="alert">
            <span>{bannerState.message}</span>
            <span className="btn-row">
              {bannerState.retry && (
                <button type="button" className="btn secondary small" onClick={() => { const r = bannerState.retry; setBanner(null); r?.(); }}>
                  Retry
                </button>
              )}
              <button type="button" className="btn secondary small" onClick={() => setBanner(null)}>Dismiss</button>
            </span>
          </div>
        )}
        {message && <div className="toast" role="status">{message}</div>}
      </div>
    </UiContext.Provider>
  );
}

/* ---------- Sheets, confirmations, full screens ---------- */

/** A bottom sheet on phones, a centered modal on desktop. Closes on Escape and on a tap of the scrim. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  // Rendered at the top of the page so a screen's own stacking order (e.g. Bill detail beside the nav) can never trap it underneath.
  return createPortal(
    <div className="scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Confirmation with a clear title, what happens, and the consequence in plain words.
 * Deletions pass `word` (ALL CAPS): the action stays disabled until it is typed exactly, case included.
 */
export function ConfirmSheet({ title, body, confirmLabel, word, destructive, onConfirm, onCancel }: {
  title: string;
  body: string;
  confirmLabel: string;
  word?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = !word || typed === word;
  async function run() {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title={title} onClose={onCancel}>
      <p>{body}</p>
      {word && (
        <div className="field">
          <label htmlFor="confirm-word">Type {word} to confirm</label>
          <input
            id="confirm-word"
            className="input mono"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      )}
      <div className="btn-row">
        <button type="button" className="btn secondary grow" onClick={onCancel}>Cancel</button>
        <button type="button" className={`btn grow${destructive ? " destructive" : ""}`} disabled={!ready || busy} onClick={() => void run()}>
          {confirmLabel}
        </button>
      </div>
    </Sheet>
  );
}

/** A full screen with a close button. `inShell` fills only the content area, leaving the side or bottom nav in view. */
export function Screen({ title, onClose, back, inShell, children }: { title: string; onClose: () => void; back?: boolean; inShell?: boolean; children: ReactNode }) {
  return (
    <div className={`screen${inShell ? " in-shell" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className="screen-head">
        <button type="button" className="icon-btn" aria-label={back ? "Back" : "Close"} onClick={onClose}>
          <Icon name={back ? "back" : "close"} />
        </button>
        <h1>{title}</h1>
      </div>
      <div className="screen-inner">{children}</div>
    </div>
  );
}

/* ---------- Loading and empty ---------- */

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" role="status" className="stack">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" />)}
    </div>
  );
}

export function Chip({ kind, children }: { kind?: "settled" | "paid" | "void" | "tag"; children: ReactNode }) {
  return <span className={`chip${kind ? ` ${kind}` : ""}`}>{children}</span>;
}

/** Bill and Share status as a text label plus colour. */
export const BILL_STATUS: Record<string, { label: string; kind?: "settled" | "paid" | "void" }> = {
  open: { label: "Open" },
  awaiting_confirmation: { label: "Awaiting confirmation", kind: "paid" },
  settled: { label: "Settled", kind: "settled" },
  voided: { label: "Voided", kind: "void" },
};

export const SHARE_STATUS: Record<string, { label: string; kind?: "settled" | "paid" | "void" }> = {
  unpaid: { label: "Unpaid" },
  marked_paid: { label: "Marked paid", kind: "paid" },
  settled: { label: "Settled", kind: "settled" },
  cancelled: { label: "Cancelled", kind: "void" },
};

/** What every Room tab needs: which Room, who is looking, and a counter that changes whenever data should be re-read. */
export type RoomCtx = {
  roomId: string;
  me: string;
  creatorId: string;
  /** The viewer's own Username. */
  myUsername: string;
  /** The Creator's name for the Room, if they gave it one. */
  roomName: string | null;
  refreshKey: number;
  refresh: () => void;
  /** Re-read the Room list (after a rename) so the title bar and switcher pick up the new name. */
  reloadRooms: () => Promise<unknown>;
};

/** Copy the Room ID or its Invite link. */
export function useCopy(roomId: string) {
  const { toast, banner } = useUi();
  const copyText = async (text: string, done: string) => {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(text);
      else {
        // The Clipboard API needs HTTPS; on plain http (e.g. a LAN address) fall back to a hidden textarea.
        const box = Object.assign(document.createElement("textarea"), { value: text });
        document.body.append(box);
        box.select();
        const ok = document.execCommand("copy");
        box.remove();
        if (!ok) throw new Error("copy refused");
      }
      toast(done);
    } catch {
      banner(SHARED.copyFailed);
    }
  };
  const link = () => inviteLink(window.location.origin, roomId);
  return {
    copyId: () => copyText(roomId, "Room ID copied"),
    copyLink: () => copyText(link(), "Invite link copied"),
  };
}

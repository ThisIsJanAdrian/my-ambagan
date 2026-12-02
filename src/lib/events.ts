export type AuditEntry = {
  id: number;
  actor_username: string;
  event_type: string;
  target_username: string | null;
  bill_title?: string | null;
  created_at: string;
};

export type EventGroup = "bills" | "payments" | "members";

/** Which Log filter an event belongs to. Room creation and role changes count as Members. */
export function eventGroup(type: string): EventGroup {
  if (type.startsWith("share_")) return "payments";
  if (type.startsWith("bill_")) return "bills";
  return "members";
}

/** Colour of the timeline dot: Voided is red, then one tint per group. */
export function eventTint(type: string): "void" | "bill" | "pay" | "member" {
  if (type === "bill_voided") return "void";
  const g = eventGroup(type);
  return g === "bills" ? "bill" : g === "payments" ? "pay" : "member";
}

/**
 * One plain sentence per event, e.g. "ana joined". In the Room's Log the Bill is named;
 * on a Bill's own timeline (`bill: false`) it is "this Bill". Unknown types stay readable.
 */
export function describe(
  { actor_username: actor, event_type, target_username: target, bill_title }: AuditEntry,
  opts: { bill: boolean } = { bill: true },
): string {
  const bill = opts.bill ? `the Bill "${bill_title ?? "?"}"` : "this Bill";
  const of = opts.bill ? ` for "${bill_title ?? "?"}"` : "";
  const share = opts.bill ? `their Share of "${bill_title ?? "?"}"` : "their Share";
  switch (event_type) {
    case "room_created": return `${actor} created the Room`;
    case "room_renamed": return `${actor} renamed the Room`;
    case "member_joined": return `${actor} joined`;
    case "member_rejoined": return `${actor} rejoined`;
    case "member_left": return `${actor} left`;
    case "member_promoted": return `${actor} promoted ${target ?? "a Member"} to Moderator`;
    case "member_kicked": return `${actor} kicked ${target ?? "a Member"}`;
    case "moderator_demoted": return `${actor} stepped down as Moderator`;
    case "bill_posted": return `${actor} posted ${bill}`;
    case "bill_voided": return `${actor} voided ${bill}`;
    case "share_marked_paid": return `${actor} marked ${share} paid to ${target ?? "the Payer"}`;
    case "share_settled": return `${actor} marked ${target ?? "a Member"}'s Share${of} settled`;
    case "share_confirmed": return `${actor} confirmed ${target ?? "a Member"}'s payment${of}`;
    case "share_rejected": return `${actor} rejected ${target ?? "a Member"}'s payment${of}`;
    // Retired approval-flow events, kept readable for entries written before ADR 0004.
    case "bill_approved": return `${actor}'s ${bill} was approved automatically`;
    case "bill_approved_by": return `${actor} approved ${target ?? "a Member"}'s ${bill}`;
    case "bill_rejected": return `${actor} rejected ${target ?? "a Member"}'s ${bill}`;
    case "bill_edited": return `${actor} edited ${bill}`;
    case "bill_withdrawn": return `${actor} withdrew ${bill}`;
    default: return `${actor}: ${event_type.replace(/_/g, " ")}`;
  }
}

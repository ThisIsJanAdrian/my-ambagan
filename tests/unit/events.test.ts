import { describe as suite, expect, it } from "vitest";
import { describe, eventGroup, eventTint, type AuditEntry } from "../../src/lib/events";

const entry = (event_type: string, extra: Partial<AuditEntry> = {}): AuditEntry => ({
  id: 1, actor_username: "ana", event_type, target_username: null, bill_title: "Dinner", created_at: "2026-12-01T10:00:00Z", ...extra,
});

suite("event groups", () => {
  it("sorts events into the Log filters", () => {
    expect(eventGroup("bill_posted")).toBe("bills");
    expect(eventGroup("bill_voided")).toBe("bills");
    expect(eventGroup("share_confirmed")).toBe("payments");
    expect(eventGroup("member_kicked")).toBe("members");
    expect(eventGroup("room_created")).toBe("members");
    expect(eventGroup("room_renamed")).toBe("members");
    expect(eventGroup("moderator_demoted")).toBe("members");
  });

  it("tints Voided red and the rest by group", () => {
    expect(eventTint("bill_voided")).toBe("void");
    expect(eventTint("bill_posted")).toBe("bill");
    expect(eventTint("share_rejected")).toBe("pay");
    expect(eventTint("member_left")).toBe("member");
  });
});

suite("describe", () => {
  it("names the Bill in the Room's Log and says 'this Bill' on the Bill's own timeline", () => {
    expect(describe(entry("bill_posted"))).toBe('ana posted the Bill "Dinner"');
    expect(describe(entry("bill_posted"), { bill: false })).toBe("ana posted this Bill");
    expect(describe(entry("share_confirmed", { target_username: "bo" }), { bill: false })).toBe("ana confirmed bo's payment");
  });

  it("words a Payer-settled Share", () => {
    expect(describe(entry("share_settled", { target_username: "bo" }))).toBe(`ana marked bo's Share for "Dinner" settled`);
    expect(describe(entry("share_settled", { target_username: "bo" }), { bill: false })).toBe("ana marked bo's Share settled");
    expect(eventGroup("share_settled")).toBe("payments");
  });

  it("keeps unknown events readable", () => {
    expect(describe(entry("something_new"))).toBe("ana: something new");
  });
});

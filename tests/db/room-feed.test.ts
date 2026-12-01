import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "./harness";

let db: Db;
beforeEach(async () => {
  db = await Db.open();
});
afterEach(async () => {
  await db.close();
});

async function setup() {
  const ana = await db.createAccountNamed("ana");
  const ben = await db.createAccountNamed("ben");
  const cat = await db.createAccountNamed("cat");
  const roomId = await ana.createRoom();
  for (const m of [ben, cat]) await m.joinRoom(roomId);
  return { ana, ben, cat, roomId };
}

const split = (...entries: [string, number][]) => entries.map(([username, amount]) => ({ username, amount }));

async function shareOf(who: { myShares: (r: string) => Promise<{ id: number; title: string }[]> }, roomId: string, title: string) {
  return (await who.myShares(roomId)).find((s) => s.title === title)!.id;
}

describe("room_bills", () => {
  it("lists every Bill to any current Member, including Bills that do not involve them", async () => {
    const { ana, ben, cat, roomId } = await setup();
    await ana.postBill(roomId, { title: "Dinner", amount: 200, shares: split(["ana", 100], ["ben", 100]) });
    const bills = await cat.roomBills(roomId);
    expect(bills.map((b) => b.title)).toEqual(["Dinner"]);
    expect(bills[0]).toMatchObject({ payer_username: "ana", amount: 200, share_count: 1, settled_count: 0, voided: false });
    expect(await ben.roomBills(roomId)).toHaveLength(1);
  });

  it("gives non-Members, former Members and Members of another Room nothing", async () => {
    const { ana, ben, roomId } = await setup();
    await ana.postBill(roomId, { title: "Dinner", amount: 200, shares: split(["ana", 100], ["cat", 100]) });
    const outsider = await db.createAccountNamed("dee");
    await outsider.createRoom();
    expect(await outsider.roomBills(roomId)).toEqual([]);
    await ben.leaveRoom(roomId);
    expect(await ben.roomBills(roomId)).toEqual([]);
    await expect(db.as(null, (q) => q("select * from public.room_bills($1)", [roomId]))).rejects.toThrow();
  });

  it("reads Open when any Share is Unpaid and shows the debtor's own Share as Settled", async () => {
    const { ana, ben, cat, roomId } = await setup();
    await ana.postBill(roomId, { title: "Dinner", amount: 300, shares: split(["ana", 100], ["ben", 100], ["cat", 100]) });
    const share = await shareOf(ben, roomId, "Dinner");
    await ben.markPaid(share);
    await ana.confirmPaid(share);
    const [forBen] = await ben.roomBills(roomId);
    expect(forBen).toMatchObject({ status: "open", share_count: 2, settled_count: 1, my_share_settled: true, i_owe: 0 });
    const [forCat] = await cat.roomBills(roomId);
    expect(forCat).toMatchObject({ status: "open", my_share_settled: false, i_owe: 100 });
  });

  it("derives Awaiting confirmation, Settled and Voided", async () => {
    const { ana, ben, cat, roomId } = await setup();
    await ana.postBill(roomId, { title: "Two", amount: 200, shares: split(["ana", 0], ["ben", 100], ["cat", 100]) });
    const b = await shareOf(ben, roomId, "Two");
    const c = await shareOf(cat, roomId, "Two");
    await ben.markPaid(b);
    expect((await ana.roomBills(roomId))[0].status).toBe("open");
    await cat.markPaid(c);
    expect((await ana.roomBills(roomId))[0].status).toBe("awaiting_confirmation");
    await ana.confirmPaid(b);
    expect((await ana.roomBills(roomId))[0].status).toBe("awaiting_confirmation");
    await ana.confirmPaid(c);
    expect((await ana.roomBills(roomId))[0]).toMatchObject({ status: "settled", settled_count: 2 });

    const open = await ana.postBill(roomId, { title: "Gone", amount: 100, shares: split(["ana", 0], ["ben", 100]) });
    await ana.voidBill(open);
    const voided = (await ana.roomBills(roomId)).find((x) => x.title === "Gone")!;
    expect(voided).toMatchObject({ status: "voided", voided: true });
  });

  it("shows what the Payer is owed, what a debtor owes, and nothing for an uninvolved Member", async () => {
    const { ana, ben, cat, roomId } = await setup();
    await ana.postBill(roomId, { title: "Dinner", amount: 200, shares: split(["ana", 100], ["ben", 100]) });
    expect((await ana.roomBills(roomId))[0]).toMatchObject({ i_am_payer: true, owed_to_me: 100, i_owe: 0, my_share_settled: null });
    expect((await ben.roomBills(roomId))[0]).toMatchObject({ i_am_payer: false, owed_to_me: 0, i_owe: 100, my_share_settled: false });
    expect((await cat.roomBills(roomId))[0]).toMatchObject({ i_am_payer: false, owed_to_me: 0, i_owe: 0, my_share_settled: null });
  });

  it("never mixes Rooms", async () => {
    const { ana, ben, roomId } = await setup();
    const other = await ana.createRoom();
    await ben.joinRoom(other);
    await ana.postBill(roomId, { title: "Here", amount: 200, shares: split(["ana", 100], ["ben", 100]) });
    await ana.postBill(other, { title: "There", amount: 200, shares: split(["ana", 100], ["ben", 100]) });
    expect((await ben.roomBills(roomId)).map((b) => b.title)).toEqual(["Here"]);
  });
});

describe("bill detail and events", () => {
  it("returns the Shares with statuses and the Bill's own history, newest first, matching the Audit log", async () => {
    const { ana, ben, cat, roomId } = await setup();
    const bill = await ana.postBill(roomId, { title: "Dinner", amount: 300, shares: split(["ana", 100], ["ben", 100], ["cat", 100]) });
    const share = await shareOf(ben, roomId, "Dinner");
    await ben.markPaid(share);
    await ana.rejectPaid(share);
    await ben.markPaid(share);
    await ana.confirmPaid(share);
    await ana.postBill(roomId, { title: "Other", amount: 100, shares: split(["ana", 0], ["cat", 100]) });

    const lines = await cat.billDetail(bill);
    expect(lines.map((l) => [l.debtor_username, l.share_amount, l.share_status]).sort()).toEqual([
      ["ben", 100, "settled"],
      ["cat", 100, "unpaid"],
    ]);
    expect(lines[0]).toMatchObject({ title: "Dinner", amount: 300, payer_username: "ana", status: "open", voided: false });

    const events = await cat.billEvents(bill);
    expect(events.map((e) => [e.event_type, e.actor_username])).toEqual([
      ["share_confirmed", "ana"],
      ["share_marked_paid", "ben"],
      ["share_rejected", "ana"],
      ["share_marked_paid", "ben"],
      ["bill_posted", "ana"],
    ]);
    // Same event types as the Audit log's own entries for this Bill.
    const audit = (await cat.auditLog(roomId)).filter((e) => e.bill_title === "Dinner").map((e) => e.event_type);
    expect(audit.filter((t) => t !== "bill_approved")).toEqual(events.map((e) => e.event_type));
  });

  it("flags a rejected Share and records a void", async () => {
    const { ana, ben, roomId } = await setup();
    const bill = await ana.postBill(roomId, { title: "Dinner", amount: 200, shares: split(["ana", 100], ["ben", 100]) });
    const share = await shareOf(ben, roomId, "Dinner");
    await ben.markPaid(share);
    await ana.rejectPaid(share);
    expect((await ben.billDetail(bill))[0]).toMatchObject({ share_status: "unpaid", rejected: true });
    await ana.voidBill(bill);
    const [line] = await ben.billDetail(bill);
    expect(line).toMatchObject({ status: "voided", voided: true, share_status: "cancelled" });
    expect((await ben.billEvents(bill))[0]).toMatchObject({ event_type: "bill_voided", actor_username: "ana" });
  });

  it("gives nothing for a Bill in another Room, to a non-Member, or to a former Member", async () => {
    const { ana, ben, roomId } = await setup();
    const bill = await ana.postBill(roomId, { title: "Dinner", amount: 200, shares: split(["ana", 100], ["cat", 100]) });
    const dee = await db.createAccountNamed("dee");
    await dee.createRoom();
    expect(await dee.billDetail(bill)).toEqual([]);
    expect(await dee.billEvents(bill)).toEqual([]);
    await ben.leaveRoom(roomId);
    expect(await ben.billDetail(bill)).toEqual([]);
    expect(await ben.billEvents(bill)).toEqual([]);
    expect(await ana.billDetail(999999999)).toEqual([]);
  });
});

describe("last-opened Room", () => {
  it("records the opened Room and returns it afterwards", async () => {
    const { ana, ben, roomId } = await setup();
    expect(await ben.lastRoom()).toBeNull();
    await ben.setLastRoom(roomId);
    expect(await ben.lastRoom()).toBe(roomId);
    const other = await ana.createRoom();
    await ana.setLastRoom(roomId);
    await ana.setLastRoom(other);
    expect(await ana.lastRoom()).toBe(other);
  });

  it("is not returned after leaving, being kicked or the Room being deleted", async () => {
    const { ana, ben, cat, roomId } = await setup();
    await ben.setLastRoom(roomId);
    await ben.leaveRoom(roomId);
    expect(await ben.lastRoom()).toBeNull();
    await cat.setLastRoom(roomId);
    await ana.kick(roomId, "cat");
    expect(await cat.lastRoom()).toBeNull();
    const doomed = await ben.createRoom();
    await ben.setLastRoom(doomed);
    await ben.run("select public.delete_room($1)", [doomed]);
    expect(await ben.lastRoom()).toBeNull();
  });

  it("refuses a Room the Account is not a Member of, and anonymous callers", async () => {
    const { ben, roomId } = await setup();
    const dee = await db.createAccountNamed("dee");
    await expect(dee.setLastRoom(roomId)).rejects.toThrow(/not a Member/);
    await expect(dee.run("select public.set_last_room($1)", ["no-such-room"])).rejects.toThrow();
    await expect(db.as(null, (q) => q("select public.set_last_room($1)", [roomId]))).rejects.toThrow();
    // No way to write the column directly.
    await expect(ben.run("update public.accounts set last_room_id = $1", [roomId])).rejects.toThrow();
  });

  it("leaves no dangling reference when the Account is deleted", async () => {
    const dee = await db.createAccountNamed("dee");
    const ana = await db.createAccountNamed("ana");
    const roomId = await ana.createRoom();
    await dee.joinRoom(roomId);
    await dee.setLastRoom(roomId);
    await dee.leaveRoom(roomId);
    await dee.run("select public.delete_account()");
    const { rows } = await db.superuser("select last_room_id from public.accounts where id = $1", [dee.id]);
    expect(rows[0].last_room_id).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "./harness";

let db: Db;
beforeEach(async () => {
  db = await Db.open();
});
afterEach(async () => {
  await db.close();
});

/** A Room with a Creator (ana), a Moderator (mod) and two regular Members (ben, cat). */
async function setup() {
  const ana = await db.createAccountNamed("ana");
  const mod = await db.createAccountNamed("mod");
  const ben = await db.createAccountNamed("ben");
  const cat = await db.createAccountNamed("cat");
  const roomId = await ana.createRoom();
  for (const m of [mod, ben, cat]) await m.joinRoom(roomId);
  await ana.promote(roomId, "mod");
  return { ana, mod, ben, cat, roomId };
}

const shareCount = async () => Number((await db.superuser("select count(*)::int as n from public.shares")).rows[0].n);

describe("posting as a Moderator", () => {
  it("is approved at once, creates Shares and records the approval in the Audit log", async () => {
    const { mod, cat, roomId } = await setup();
    await mod.postBill(roomId, { title: "Dinner", amount: 400 });
    expect(await cat.myShares(roomId)).toEqual([{ payer_username: "mod", title: "Dinner", amount: 100, status: "unpaid" }]);
    expect(await shareCount()).toBe(3);
    const types = (await mod.auditLog(roomId)).map((e) => e.event_type);
    expect(types.slice(0, 2)).toEqual(["bill_approved", "bill_posted"]);
  });
});

describe("approving a Pending Bill", () => {
  it("leaves a regular Member's Bill Pending with no Shares", async () => {
    const { ben, cat, roomId } = await setup();
    await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    expect(await cat.myShares(roomId)).toEqual([]);
    expect(await shareCount()).toBe(0);
  });

  it("lets the Creator approve: Shares appear for each debtor and the approval is logged", async () => {
    const { ana, ben, cat, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await ana.approveBill(bill);
    expect(await cat.myShares(roomId)).toEqual([{ payer_username: "ben", title: "Lunch", amount: 100, status: "unpaid" }]);
    expect(await ben.myShares(roomId)).toEqual([]);
    expect(await shareCount()).toBe(3);
    const [latest] = await ana.auditLog(roomId);
    expect(latest).toMatchObject({ actor_username: "ana", event_type: "bill_approved_by", target_username: "ben", bill_title: "Lunch" });
  });

  it("lets a Moderator approve", async () => {
    const { mod, ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await mod.approveBill(bill);
    expect(await shareCount()).toBe(3);
  });

  it("refuses a regular Member, even the Payer", async () => {
    const { ben, cat, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await expect(cat.approveBill(bill)).rejects.toThrow(/only the Creator or a Moderator/i);
    await expect(ben.approveBill(bill)).rejects.toThrow(/only the Creator or a Moderator/i);
    expect(await shareCount()).toBe(0);
  });

  it("refuses outsiders, former Members, anonymous callers and unknown Bills", async () => {
    const { ana, ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    const eve = await db.createAccountNamed("eve");
    await expect(eve.approveBill(bill)).rejects.toThrow(/only the Creator or a Moderator/i);
    await expect(db.as(null, (q) => q("select public.approve_bill($1)", [bill]))).rejects.toThrow();
    await expect(ana.approveBill(999999)).rejects.toThrow(/no such bill/i);
  });

  it("refuses a former Moderator who stepped down", async () => {
    const { mod, ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await mod.demoteSelf(roomId);
    await expect(mod.approveBill(bill)).rejects.toThrow(/only the Creator or a Moderator/i);
  });

  it("refuses a Bill that is already decided, so Shares are never created twice", async () => {
    const { ana, ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await ana.approveBill(bill);
    await expect(ana.approveBill(bill)).rejects.toThrow(/no longer pending/i);
    expect(await shareCount()).toBe(3);
  });
});

describe("rejecting a Pending Bill", () => {
  it("lets the Creator or a Moderator reject with a note: no Shares, logged", async () => {
    const { ana, mod, ben, roomId } = await setup();
    const first = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    const second = await ben.postBill(roomId, { title: "Taxi", amount: 200 });
    await ana.rejectBill(first, "Receipt missing");
    await mod.rejectBill(second);
    expect(await shareCount()).toBe(0);
    const log = await ana.auditLog(roomId);
    expect(log[1]).toMatchObject({ actor_username: "ana", event_type: "bill_rejected", target_username: "ben", bill_title: "Lunch" });
    expect(log[0]).toMatchObject({ actor_username: "mod", event_type: "bill_rejected", bill_title: "Taxi" });
  });

  it("refuses a regular Member and a Bill already decided", async () => {
    const { ana, ben, cat, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await expect(cat.rejectBill(bill)).rejects.toThrow(/only the Creator or a Moderator/i);
    await expect(ben.rejectBill(bill)).rejects.toThrow(/only the Creator or a Moderator/i);
    await ana.rejectBill(bill);
    await expect(ana.rejectBill(bill)).rejects.toThrow(/no longer pending/i);
    await expect(ana.approveBill(bill)).rejects.toThrow(/no longer pending/i);
  });

  it("refuses a note that is too long", async () => {
    const { ana, ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await expect(ana.rejectBill(bill, "x".repeat(1001))).rejects.toThrow(/too long/i);
  });
});

describe("the list of Pending Bills", () => {
  it("shows the Creator and Moderators every Pending Bill, oldest first, with its split", async () => {
    const { ana, mod, ben, cat, roomId } = await setup();
    await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await cat.postBill(roomId, { title: "Taxi", amount: 100, shares: [{ username: "ben", amount: 60 }, { username: "cat", amount: 40 }] });
    for (const viewer of [ana, mod]) {
      const list = await viewer.pendingBills(roomId);
      expect(list.map((b) => [b.payer_username, b.title, b.amount])).toEqual([["ben", "Lunch", 400], ["cat", "Taxi", 100]]);
      expect(list[1].shares).toEqual([{ username: "ben", amount: 60 }, { username: "cat", amount: 40 }]);
    }
  });

  it("drops a Bill once it is approved or rejected", async () => {
    const { ana, ben, roomId } = await setup();
    const a = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    const b = await ben.postBill(roomId, { title: "Taxi", amount: 200 });
    await ana.approveBill(a);
    await ana.rejectBill(b);
    expect(await ana.pendingBills(roomId)).toEqual([]);
  });

  it("is closed to regular Members and non-Members", async () => {
    const { ben, cat, roomId } = await setup();
    await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    const eve = await db.createAccountNamed("eve");
    await expect(cat.pendingBills(roomId)).rejects.toThrow(/only the Creator or a Moderator/i);
    await expect(ben.pendingBills(roomId)).rejects.toThrow(/only the Creator or a Moderator/i);
    await expect(eve.pendingBills(roomId)).rejects.toThrow(/only the Creator or a Moderator/i);
  });
});

describe("a Payer's own Bills", () => {
  it("shows Pending Bills, and a Rejected Bill with its note", async () => {
    const { ana, ben, cat, roomId } = await setup();
    const lunch = await ben.postBill(roomId, { title: "Lunch", description: "Burgers", amount: 400 });
    const taxi = await ben.postBill(roomId, { title: "Taxi", amount: 200 });
    await ana.rejectBill(taxi, "Receipt missing");
    const mine = await ben.myBills(roomId);
    expect(mine.map((b) => [b.id, b.status, b.reject_note])).toEqual([[taxi, "rejected", "Receipt missing"], [lunch, "pending", null]]);
    expect(mine[1]).toMatchObject({ title: "Lunch", description: "Burgers", amount: 400 });
    expect(await cat.myBills(roomId)).toEqual([]);
  });

  it("lets the Payer post a corrected Bill after a rejection", async () => {
    const { ana, ben, cat, roomId } = await setup();
    const bad = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await ana.rejectBill(bad, "Wrong amount");
    const good = await ben.postBill(roomId, { title: "Lunch", amount: 350 });
    await ana.approveBill(good);
    expect((await cat.myShares(roomId))[0]).toMatchObject({ amount: 87 });
  });

  it("no longer lists an Approved Bill", async () => {
    const { ana, ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await ana.approveBill(bill);
    expect(await ben.myBills(roomId)).toEqual([]);
  });
});

describe("editing a Pending Bill", () => {
  it("lets the Payer change the fields and split, and logs it", async () => {
    const { ana, ben, cat, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await ben.editBill(bill, { title: "Team lunch", description: "Fixed", amount: 300, shares: [{ username: "cat", amount: 300 }] });
    expect(await ben.myBills(roomId)).toMatchObject([{ id: bill, title: "Team lunch", description: "Fixed", amount: 300, status: "pending", shares: [{ username: "cat", amount: 300 }] }]);
    expect((await ana.auditLog(roomId))[0]).toMatchObject({ actor_username: "ben", event_type: "bill_edited", bill_title: "Team lunch" });
    await ana.approveBill(bill);
    expect(await cat.myShares(roomId)).toMatchObject([{ title: "Team lunch", amount: 300 }]);
  });

  it("applies the same checks as posting", async () => {
    const { ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await expect(ben.editBill(bill, { title: " ", amount: 400 })).rejects.toThrow(/title/i);
    await expect(ben.editBill(bill, { title: "x", amount: 100, shares: [{ username: "cat", amount: 40 }] })).rejects.toThrow(/add up to 40/i);
    expect((await ben.myBills(roomId))[0]).toMatchObject({ title: "Lunch", amount: 400 });
  });

  it("is refused to everyone but the Payer, even the Creator", async () => {
    const { ana, mod, ben, cat, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    for (const other of [ana, mod, cat]) {
      await expect(other.editBill(bill, { title: "Hijack", amount: 400 })).rejects.toThrow(/only the Payer/i);
    }
  });

  it("is refused once the Bill is decided, and an Approved Bill is frozen for everyone", async () => {
    const { ana, ben, roomId } = await setup();
    const approved = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    const rejected = await ben.postBill(roomId, { title: "Taxi", amount: 200 });
    await ana.approveBill(approved);
    await ana.rejectBill(rejected);
    await expect(ben.editBill(approved, { title: "Free", amount: 1 })).rejects.toThrow(/no longer pending/i);
    await expect(ben.editBill(rejected, { title: "Retry", amount: 200 })).rejects.toThrow(/no longer pending/i);
    const own = await ana.postBill(roomId, { title: "Creator's", amount: 300 });
    await expect(ana.editBill(own, { title: "Changed", amount: 300 })).rejects.toThrow(/no longer pending/i);
  });

  it("is refused to a Payer who has left the Room", async () => {
    const { ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await ben.leaveRoom(roomId);
    await expect(ben.editBill(bill, { title: "Still", amount: 400 })).rejects.toThrow(/not a member/i);
  });
});

describe("withdrawing a Pending Bill", () => {
  it("lets the Payer withdraw it: it leaves both lists, creates no Shares and is logged", async () => {
    const { ana, ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await ben.withdrawBill(bill);
    expect(await ben.myBills(roomId)).toEqual([]);
    expect(await ana.pendingBills(roomId)).toEqual([]);
    expect(await shareCount()).toBe(0);
    expect((await ana.auditLog(roomId))[0]).toMatchObject({ actor_username: "ben", event_type: "bill_withdrawn", bill_title: "Lunch" });
    await expect(ana.approveBill(bill)).rejects.toThrow(/no longer pending/i);
  });

  it("is refused to everyone but the Payer", async () => {
    const { ana, cat, ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await expect(ana.withdrawBill(bill)).rejects.toThrow(/only the Payer/i);
    await expect(cat.withdrawBill(bill)).rejects.toThrow(/only the Payer/i);
  });

  it("is refused once decided or already withdrawn", async () => {
    const { ana, ben, roomId } = await setup();
    const approved = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    const rejected = await ben.postBill(roomId, { title: "Taxi", amount: 200 });
    const withdrawn = await ben.postBill(roomId, { title: "Snacks", amount: 100 });
    await ana.approveBill(approved);
    await ana.rejectBill(rejected);
    await ben.withdrawBill(withdrawn);
    for (const id of [approved, rejected, withdrawn]) {
      await expect(ben.withdrawBill(id)).rejects.toThrow(/no longer pending/i);
    }
    expect(await shareCount()).toBe(3);
  });

  it("refuses unknown Bills and anonymous callers", async () => {
    const { ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await expect(ben.withdrawBill(999999)).rejects.toThrow(/no such bill/i);
    await expect(db.as(null, (q) => q("select public.withdraw_bill($1)", [bill]))).rejects.toThrow();
    await expect(db.as(null, (q) => q("select public.edit_bill($1, 'x', null, 1, null)", [bill]))).rejects.toThrow();
  });
});

describe("approving after Membership changed", () => {
  it("refuses when a debtor has left, creating no Shares, and the Bill can still be rejected", async () => {
    const { ana, ben, cat, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await cat.leaveRoom(roomId);
    await expect(ana.approveBill(bill)).rejects.toThrow(/no longer a Member/i);
    expect(await shareCount()).toBe(0);
    await ana.rejectBill(bill, "Cat left; repost");
  });

  it("refuses when the Payer has left", async () => {
    const { ana, ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await ben.leaveRoom(roomId);
    await expect(ana.approveBill(bill)).rejects.toThrow(/no longer a Member/i);
  });
});

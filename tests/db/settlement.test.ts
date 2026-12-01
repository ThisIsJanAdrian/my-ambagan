import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "./harness";

let db: Db;
beforeEach(async () => {
  db = await Db.open();
});
afterEach(async () => {
  await db.close();
});

/** A Room with a Creator (ana), a Moderator (mod) and two regular Members (ben, cat). ben posts a 300 Bill: cat and ana owe 100 each. */
async function setup() {
  const ana = await db.createAccountNamed("ana");
  const mod = await db.createAccountNamed("mod");
  const ben = await db.createAccountNamed("ben");
  const cat = await db.createAccountNamed("cat");
  const roomId = await ana.createRoom();
  for (const m of [mod, ben, cat]) await m.joinRoom(roomId);
  await ana.promote(roomId, "mod");
  // ben pays 300; cat owes 100, ana owes 100, ben keeps 100.
  const bill = await ben.postBill(roomId, {
    title: "Lunch",
    amount: 300,
    shares: [{ username: "ben", amount: 100 }, { username: "cat", amount: 100 }, { username: "ana", amount: 100 }],
  });
  const [catShare] = await cat.myShares(roomId);
  const [anaShare] = await ana.myShares(roomId);
  return { ana, mod, ben, cat, roomId, bill, catShare, anaShare };
}

const payments = async (shareId: number) =>
  (await db.keep("select kind, amount from public.share_payments where share_id = $1 order by id", [shareId])).rows;

describe("marking a Share paid", () => {
  it("lets the debtor mark their own Unpaid Share, which the Payer then sees awaiting confirmation", async () => {
    const { ben, cat, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    expect((await cat.myShares(roomId))[0]).toMatchObject({ status: "marked_paid", rejected: false });
    expect(await ben.awaitingConfirmation(roomId)).toEqual([{ id: catShare.id, debtor_username: "cat", title: "Lunch", amount: 100 }]);
  });

  it("stores a payment record for the full amount and writes the Audit log", async () => {
    const { ana, cat, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    expect(await payments(catShare.id)).toEqual([{ kind: "marked", amount: 100 }]);
    expect((await ana.auditLog(roomId))[0]).toMatchObject({ actor_username: "cat", event_type: "share_marked_paid", target_username: "ben", bill_title: "Lunch" });
  });

  it("refuses anyone but the debtor, the Payer and Moderators included", async () => {
    const { ana, mod, ben, cat, roomId, catShare } = await setup();
    for (const who of [ben, ana, mod]) await expect(who.markPaid(catShare.id)).rejects.toThrow(/only the person who owes/i);
    expect((await cat.myShares(roomId))[0].status).toBe("unpaid");
  });

  it("refuses outsiders, former Members, anonymous callers and unknown Shares", async () => {
    const { ana, cat, roomId, bill, catShare } = await setup();
    const eve = await db.createAccountNamed("eve");
    await expect(eve.markPaid(catShare.id)).rejects.toThrow(/no such share/i);
    await expect(db.as(null, (q) => q("select public.mark_share_paid($1)", [catShare.id]))).rejects.toThrow();
    await expect(cat.markPaid(999999)).rejects.toThrow(/no such share/i);
    await ana.voidBill(bill); // an unsettled Share would block leaving (#014)
    await cat.leaveRoom(roomId);
    await expect(cat.markPaid(catShare.id)).rejects.toThrow(/no such share/i);
  });

  it("refuses marking twice", async () => {
    const { cat, catShare } = await setup();
    await cat.markPaid(catShare.id);
    await expect(cat.markPaid(catShare.id)).rejects.toThrow(/already marked paid/i);
    expect(await payments(catShare.id)).toHaveLength(1);
  });

  it("refuses marking a Settled or Cancelled Share", async () => {
    const { ben, cat, ana, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    await ben.confirmPaid(catShare.id);
    await expect(cat.markPaid(catShare.id)).rejects.toThrow(/already settled/i);
    const [anaShare] = await ana.myShares(roomId);
    await db.keep("update public.shares set status = 'cancelled' where id = $1", [anaShare.id]);
    await expect(ana.markPaid(anaShare.id)).rejects.toThrow(/cancelled/i);
  });
});

describe("confirming and rejecting", () => {
  it("lets the Payer confirm, which settles the Share, records it and logs it", async () => {
    const { ana, ben, cat, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    await ben.confirmPaid(catShare.id);
    expect((await cat.myShares(roomId)).find((s) => s.id === catShare.id)?.status).toBe("settled");
    expect(await ben.awaitingConfirmation(roomId)).toEqual([]);
    expect(await payments(catShare.id)).toEqual([{ kind: "marked", amount: 100 }, { kind: "confirmed", amount: 100 }]);
    expect((await ana.auditLog(roomId))[0]).toMatchObject({ actor_username: "ben", event_type: "share_confirmed", target_username: "cat", bill_title: "Lunch" });
  });

  it("lets the Payer reject, returning the Share to Unpaid with the rejection visible to the debtor", async () => {
    const { ana, ben, cat, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    await ben.rejectPaid(catShare.id);
    expect((await cat.myShares(roomId))[0]).toMatchObject({ status: "unpaid", rejected: true });
    expect(await ben.awaitingConfirmation(roomId)).toEqual([]);
    expect(await payments(catShare.id)).toEqual([{ kind: "marked", amount: 100 }, { kind: "rejected", amount: 100 }]);
    expect((await ana.auditLog(roomId))[0]).toMatchObject({ actor_username: "ben", event_type: "share_rejected", target_username: "cat" });
  });

  it("lets the debtor mark again after a rejection, clearing the rejected flag", async () => {
    const { ben, cat, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    await ben.rejectPaid(catShare.id);
    await cat.markPaid(catShare.id);
    expect((await cat.myShares(roomId))[0]).toMatchObject({ status: "marked_paid", rejected: false });
    await ben.confirmPaid(catShare.id);
    expect((await payments(catShare.id)).map((p) => p.kind)).toEqual(["marked", "rejected", "marked", "confirmed"]);
  });

  it("refuses everyone but the Payer, the debtor, Creator and Moderators included", async () => {
    const { ana, mod, ben, cat, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    for (const who of [cat, ana, mod]) {
      await expect(who.confirmPaid(catShare.id)).rejects.toThrow(/only the Payer/i);
      await expect(who.rejectPaid(catShare.id)).rejects.toThrow(/only the Payer/i);
    }
    expect((await cat.myShares(roomId))[0].status).toBe("marked_paid");
    expect(await ben.awaitingConfirmation(roomId)).toHaveLength(1);
  });

  it("refuses outsiders, former Members, anonymous callers and unknown Shares", async () => {
    const { ana, ben, cat, roomId, bill, catShare } = await setup();
    await cat.markPaid(catShare.id);
    const eve = await db.createAccountNamed("eve");
    await expect(eve.confirmPaid(catShare.id)).rejects.toThrow(/no such share/i);
    await expect(db.as(null, (q) => q("select public.confirm_share_paid($1)", [catShare.id]))).rejects.toThrow();
    await expect(ben.confirmPaid(999999)).rejects.toThrow(/no such share/i);
    await ana.voidBill(bill); // an unsettled Share would block leaving (#014)
    await ben.leaveRoom(roomId);
    await expect(ben.rejectPaid(catShare.id)).rejects.toThrow(/no such share/i);
  });

  it("refuses to decide a Share that is Unpaid", async () => {
    const { ben, catShare } = await setup();
    await expect(ben.confirmPaid(catShare.id)).rejects.toThrow(/not been marked paid/i);
    await expect(ben.rejectPaid(catShare.id)).rejects.toThrow(/not been marked paid/i);
  });

  it("freezes a Settled Share: it cannot be confirmed again, rejected or marked", async () => {
    const { ben, cat, catShare } = await setup();
    await cat.markPaid(catShare.id);
    await ben.confirmPaid(catShare.id);
    await expect(ben.confirmPaid(catShare.id)).rejects.toThrow(/already settled/i);
    await expect(ben.rejectPaid(catShare.id)).rejects.toThrow(/already settled/i);
    await expect(cat.markPaid(catShare.id)).rejects.toThrow(/already settled/i);
    expect(await payments(catShare.id)).toHaveLength(2);
  });

  it("refuses to decide a Share whose Bill was voided", async () => {
    const { ben, cat, bill, catShare } = await setup();
    await cat.markPaid(catShare.id);
    await ben.voidBill(bill);
    await expect(ben.confirmPaid(catShare.id)).rejects.toThrow(/cancelled/i);
    await expect(ben.rejectPaid(catShare.id)).rejects.toThrow(/cancelled/i);
  });
});

describe("history", () => {
  it("keeps Settled Shares reachable for both the debtor and the Payer, and only for them", async () => {
    const { ana, ben, cat, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    await ben.confirmPaid(catShare.id);
    const expected = [{ id: catShare.id, payer_username: "ben", debtor_username: "cat", title: "Lunch", amount: 100 }];
    expect(await cat.settledHistory(roomId)).toEqual(expected);
    expect(await ben.settledHistory(roomId)).toEqual(expected);
    expect(await ana.settledHistory(roomId)).toEqual([]);
  });

  it("is empty for non-Members and omits Shares that are not Settled", async () => {
    const { ben, cat, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    expect(await ben.settledHistory(roomId)).toEqual([]);
    const eve = await db.createAccountNamed("eve");
    expect(await eve.settledHistory(roomId)).toEqual([]);
  });
});

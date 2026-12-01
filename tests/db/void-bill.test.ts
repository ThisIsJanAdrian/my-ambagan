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

const settle = (billId: number) =>
  db.keep("update public.shares set status = 'settled' where bill_id = $1 and debtor_id = (select id from public.accounts where username = 'cat')", [billId]);

describe("voiding a Bill", () => {
  it("lets the Payer void their own Bill: its Shares leave the debtors' feeds and it is logged", async () => {
    const { ana, ben, cat, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    expect(await cat.myShares(roomId)).toHaveLength(1);
    await ben.voidBill(bill);
    expect(await cat.myShares(roomId)).toEqual([]);
    expect((await ana.auditLog(roomId))[0]).toMatchObject({ actor_username: "ben", event_type: "bill_voided", bill_title: "Lunch" });
  });

  it("lets the Creator or a Moderator void anyone's Bill", async () => {
    const { ana, mod, ben, cat, roomId } = await setup();
    const first = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    const second = await cat.postBill(roomId, { title: "Taxi", amount: 200 });
    await ana.voidBill(first);
    await mod.voidBill(second);
    expect(await ben.myShares(roomId)).toEqual([]);
    expect(await cat.myShares(roomId)).toEqual([]);
    expect((await ana.auditLog(roomId))[0]).toMatchObject({ actor_username: "mod", event_type: "bill_voided", bill_title: "Taxi" });
  });

  it("cancels Marked-paid Shares too", async () => {
    const { ben, cat, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await db.keep("update public.shares set status = 'marked_paid' where bill_id = $1", [bill]);
    await ben.voidBill(bill);
    expect(await cat.myShares(roomId)).toEqual([]);
  });

  it("refuses a regular Member who is not the Payer", async () => {
    const { ben, cat, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await expect(cat.voidBill(bill)).rejects.toThrow(/only the Payer, the Creator or a Moderator/i);
    expect(await cat.myShares(roomId)).toHaveLength(1);
  });

  it("refuses outsiders, former Members, anonymous callers and unknown Bills", async () => {
    const { ana, ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    const eve = await db.createAccountNamed("eve");
    await expect(eve.voidBill(bill)).rejects.toThrow(/no such bill/i);
    await expect(db.as(null, (q) => q("select public.void_bill($1)", [bill]))).rejects.toThrow();
    await expect(ana.voidBill(999999)).rejects.toThrow(/no such bill/i);
    await ana.voidBill(bill); // an unsettled Share would block leaving (#014)
    await ben.leaveRoom(roomId);
    await expect(ben.voidBill(bill)).rejects.toThrow(/no such bill/i);
  });

  it("gives outsiders the same error for a real Bill and a missing one", async () => {
    const { ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    const eve = await db.createAccountNamed("eve");
    const real = await eve.voidBill(bill).catch((e: Error) => e.message);
    const missing = await eve.voidBill(999999).catch((e: Error) => e.message);
    expect(real).toBe(missing);
    expect(real).toMatch(/no such bill/i);
  });

  it("refuses a Moderator who stepped down", async () => {
    const { mod, ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await mod.demoteSelf(roomId);
    await expect(mod.voidBill(bill)).rejects.toThrow(/only the Payer, the Creator or a Moderator/i);
  });

  it("is refused, with the reason, once any Share is Settled", async () => {
    const { ana, ben, cat, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await settle(bill);
    for (const who of [ben, ana]) await expect(who.voidBill(bill)).rejects.toThrow(/settled/i);
    expect(await cat.myShares(roomId)).toHaveLength(1);
  });

  it("is refused when the Bill is already voided", async () => {
    const { ben, roomId } = await setup();
    const bill = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await ben.voidBill(bill);
    await expect(ben.voidBill(bill)).rejects.toThrow(/already voided/i);
  });
});

describe("the Bills a caller can void", () => {
  it("shows a Payer only their own live Bills", async () => {
    const { ben, cat, roomId } = await setup();
    const mine = await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    await cat.postBill(roomId, { title: "Taxi", amount: 200 });
    const gone = await ben.postBill(roomId, { title: "Oops", amount: 100 });
    await ben.voidBill(gone);
    expect((await ben.voidableBills(roomId)).map((b) => b.id)).toEqual([mine]);
  });

  it("shows the Creator and Moderators every live Bill, but not Settled ones", async () => {
    const { ana, mod, ben, cat, roomId } = await setup();
    await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    const settled = await cat.postBill(roomId, { title: "Taxi", amount: 200 });
    await db.keep("update public.shares set status = 'settled' where bill_id = $1", [settled]);
    for (const viewer of [ana, mod]) {
      expect((await viewer.voidableBills(roomId)).map((b) => b.title)).toEqual(["Lunch"]);
    }
  });

  it("is empty for a regular Member with no Bills, and for non-Members", async () => {
    const { ben, cat, roomId } = await setup();
    await ben.postBill(roomId, { title: "Lunch", amount: 400 });
    const eve = await db.createAccountNamed("eve");
    expect(await cat.voidableBills(roomId)).toEqual([]);
    expect(await eve.voidableBills(roomId)).toEqual([]);
  });
});

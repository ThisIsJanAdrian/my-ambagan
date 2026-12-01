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

describe("room balances", () => {
  it("nets what is owed each way per person, with gross totals in each direction", async () => {
    const { ana, ben, roomId } = await setup();
    // ben owes ana 100; ana owes ben 40 -> ana is owed a net of 60.
    await ana.postBill(roomId, { title: "Dinner", amount: 200, shares: split(["ana", 100], ["ben", 100]) });
    await ben.postBill(roomId, { title: "Taxi", amount: 80, shares: split(["ben", 40], ["ana", 40]) });
    expect(await ana.roomBalances(roomId)).toEqual([{ username: "ben", owed_to_me: 100, i_owe: 40, net: 60 }]);
    expect(await ben.roomBalances(roomId)).toEqual([{ username: "ana", owed_to_me: 40, i_owe: 100, net: -60 }]);
  });

  it("reports a debt as a negative net for the debtor", async () => {
    const { ana, ben, cat, roomId } = await setup();
    await ben.postBill(roomId, { title: "Lunch", amount: 300, shares: split(["ben", 100], ["ana", 100], ["cat", 100]) });
    expect(await ana.roomBalances(roomId)).toEqual([{ username: "ben", owed_to_me: 0, i_owe: 100, net: -100 }]);
    expect(await cat.roomBalances(roomId)).toEqual([{ username: "ben", owed_to_me: 0, i_owe: 100, net: -100 }]);
    expect(await ben.roomBalances(roomId)).toEqual([
      { username: "ana", owed_to_me: 100, i_owe: 0, net: 100 },
      { username: "cat", owed_to_me: 100, i_owe: 0, net: 100 },
    ]);
  });

  it("still counts a Marked-paid Share until the Payer confirms it", async () => {
    const { ana, ben, roomId } = await setup();
    await ana.postBill(roomId, { title: "Dinner", amount: 200, shares: split(["ana", 100], ["ben", 100]) });
    const [share] = await ben.myShares(roomId);
    await ben.markPaid(share.id);
    expect(await ana.roomBalances(roomId)).toEqual([{ username: "ben", owed_to_me: 100, i_owe: 0, net: 100 }]);
  });

  it("leaves out Settled Shares", async () => {
    const { ana, ben, roomId } = await setup();
    await ana.postBill(roomId, { title: "Dinner", amount: 200, shares: split(["ana", 100], ["ben", 100]) });
    const [share] = await ben.myShares(roomId);
    await ben.markPaid(share.id);
    await ana.confirmPaid(share.id);
    expect(await ana.roomBalances(roomId)).toEqual([]);
    expect(await ben.roomBalances(roomId)).toEqual([]);
  });

  it("leaves out Voided Bills", async () => {
    const { ana, ben, roomId } = await setup();
    const bill = await ana.postBill(roomId, { title: "Dinner", amount: 200, shares: split(["ana", 100], ["ben", 100]) });
    await ana.voidBill(bill);
    expect(await ana.roomBalances(roomId)).toEqual([]);
    expect(await ben.roomBalances(roomId)).toEqual([]);
  });

  it("never mixes different Rooms", async () => {
    const { ana, ben, roomId } = await setup();
    const other = await ana.createRoom();
    await ben.joinRoom(other);
    await ana.postBill(roomId, { title: "Dinner", amount: 200, shares: split(["ana", 100], ["ben", 100]) });
    await ben.postBill(other, { title: "Taxi", amount: 80, shares: split(["ben", 40], ["ana", 40]) });
    expect(await ana.roomBalances(roomId)).toEqual([{ username: "ben", owed_to_me: 100, i_owe: 0, net: 100 }]);
    expect(await ana.roomBalances(other)).toEqual([{ username: "ben", owed_to_me: 0, i_owe: 40, net: -40 }]);
  });

  it("ignores balances between other people, and serves nothing to outsiders or anonymous callers", async () => {
    const { ana, cat, roomId } = await setup();
    await ana.postBill(roomId, { title: "Dinner", amount: 200, shares: split(["ana", 100], ["ben", 100]) });
    expect(await cat.roomBalances(roomId)).toEqual([]);
    const eve = await db.createAccountNamed("eve");
    expect(await eve.roomBalances(roomId)).toEqual([]);
    await expect(db.as(null, (q) => q("select * from public.room_balances($1)", [roomId]))).rejects.toThrow();
  });
});

describe("voided Bills in history", () => {
  it("keeps a Voided Bill visible to its Payer and debtors, and hides it from others", async () => {
    const { ana, ben, cat, roomId } = await setup();
    const bill = await ana.postBill(roomId, { title: "Dinner", amount: 200, shares: split(["ana", 100], ["ben", 100]) });
    await ana.voidBill(bill);
    const expected = [{ id: bill, payer_username: "ana", title: "Dinner", amount: 200 }];
    expect(await ana.voidedBills(roomId)).toEqual(expected);
    expect(await ben.voidedBills(roomId)).toEqual(expected);
    expect(await cat.voidedBills(roomId)).toEqual([]);
  });

  it("does not list live Bills", async () => {
    const { ana, roomId } = await setup();
    await ana.postBill(roomId, { title: "Dinner", amount: 200 });
    expect(await ana.voidedBills(roomId)).toEqual([]);
  });
});

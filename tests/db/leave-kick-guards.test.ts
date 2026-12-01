import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "./harness";

let db: Db;
beforeEach(async () => {
  db = await Db.open();
});
afterEach(async () => {
  await db.close();
});

/** ana (Creator), mod (Moderator), ben, cat, dan. ben pays a 200 "Lunch": cat owes 100, ben keeps 100. dan has no Shares. */
async function setup() {
  const ana = await db.createAccountNamed("ana");
  const mod = await db.createAccountNamed("mod");
  const ben = await db.createAccountNamed("ben");
  const cat = await db.createAccountNamed("cat");
  const dan = await db.createAccountNamed("dan");
  const roomId = await ana.createRoom();
  for (const m of [mod, ben, cat, dan]) await m.joinRoom(roomId);
  await ana.promote(roomId, "mod");
  const billId = await ben.postBill(roomId, {
    title: "Lunch",
    amount: 200,
    shares: [{ username: "ben", amount: 100 }, { username: "cat", amount: 100 }],
  });
  const [catShare] = await cat.myShares(roomId);
  return { ana, mod, ben, cat, dan, roomId, billId, catShare };
}

describe("leaving", () => {
  it("is refused for a debtor with an unsettled Share, naming the Share", async () => {
    const { cat, roomId } = await setup();
    await expect(cat.leaveRoom(roomId)).rejects.toThrow(/unsettled.*Lunch/i);
    expect((await cat.myShares(roomId)).length).toBe(1); // still a Member
  });

  it("is refused for a Payer with an unsettled Share owed to them", async () => {
    const { ben, roomId } = await setup();
    await expect(ben.leaveRoom(roomId)).rejects.toThrow(/unsettled.*Lunch/i);
  });

  it("is free for a Member with no Shares", async () => {
    const { dan, roomId } = await setup();
    await dan.leaveRoom(roomId);
  });

  it("still blocks while a Share is Marked paid", async () => {
    const { cat, ben, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    await expect(cat.leaveRoom(roomId)).rejects.toThrow(/unsettled/i);
    await expect(ben.leaveRoom(roomId)).rejects.toThrow(/unsettled/i);
  });

  it("works again once the Share is Settled", async () => {
    const { cat, ben, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    await ben.confirmPaid(catShare.id);
    await cat.leaveRoom(roomId);
    await ben.leaveRoom(roomId);
  });

  it("works again once the Bill is voided", async () => {
    const { cat, ben, roomId, billId } = await setup();
    await ben.voidBill(billId);
    await cat.leaveRoom(roomId);
    await ben.leaveRoom(roomId);
  });

  it("still blocks after a rejected mark", async () => {
    const { cat, ben, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    await ben.rejectPaid(catShare.id);
    await expect(cat.leaveRoom(roomId)).rejects.toThrow(/unsettled/i);
  });
});

describe("kicking", () => {
  it("is refused for a debtor or Payer with an unsettled Share, telling the kicker to void the Bills", async () => {
    const { ana, mod, roomId } = await setup();
    await expect(ana.kick(roomId, "cat")).rejects.toThrow(/void the relevant Bills first/i);
    await expect(mod.kick(roomId, "ben")).rejects.toThrow(/unsettled.*Lunch.*void/i);
  });

  it("is free for a Member with no Shares", async () => {
    const { ana, roomId } = await setup();
    await ana.kick(roomId, "dan");
  });

  it("still blocks while Marked paid, and works once Settled", async () => {
    const { ana, cat, ben, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    await expect(ana.kick(roomId, "cat")).rejects.toThrow(/unsettled/i);
    await ben.confirmPaid(catShare.id);
    await ana.kick(roomId, "cat");
    await ana.kick(roomId, "ben");
  });

  it("works once the Bill is voided", async () => {
    const { ana, ben, roomId, billId } = await setup();
    await ben.voidBill(billId);
    await ana.kick(roomId, "cat");
    await ana.kick(roomId, "ben");
  });

  it("only counts Shares in that Room", async () => {
    const { ana, cat, dan, roomId } = await setup();
    const other = await ana.createRoom();
    await dan.joinRoom(other);
    await cat.joinRoom(other);
    await ana.kick(other, "cat");
    await expect(ana.kick(roomId, "cat")).rejects.toThrow(/unsettled/i);
  });
});

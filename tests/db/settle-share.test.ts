import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "./harness";

let db: Db;
beforeEach(async () => {
  db = await Db.open();
});
afterEach(async () => {
  await db.close();
});

/** ben (Payer) posts a 300 "Lunch": cat owes 100, dan owes 100, ben keeps 100. ana is the Creator. */
async function setup() {
  const ana = await db.createAccountNamed("ana");
  const ben = await db.createAccountNamed("ben");
  const cat = await db.createAccountNamed("cat");
  const dan = await db.createAccountNamed("dan");
  const roomId = await ana.createRoom();
  for (const m of [ben, cat, dan]) await m.joinRoom(roomId);
  const billId = await ben.postBill(roomId, {
    title: "Lunch",
    amount: 300,
    shares: [{ username: "ben", amount: 100 }, { username: "cat", amount: 100 }, { username: "dan", amount: 100 }],
  });
  const [catShare] = await cat.myShares(roomId);
  const [danShare] = await dan.myShares(roomId);
  return { ana, ben, cat, dan, roomId, billId, catShare, danShare };
}

const settle = (who: { run: (t: string, p?: unknown[]) => Promise<unknown> }, shareId: number) =>
  who.run("select public.settle_share($1)", [shareId]);

describe("settle_share", () => {
  it("lets the Payer settle an Unpaid Share without the debtor marking it", async () => {
    const { ben, cat, roomId, catShare } = await setup();
    await settle(ben, catShare.id);
    expect((await cat.myShares(roomId)).find((s) => s.id === catShare.id)?.status).toBe("settled");
    expect((await ben.settledShares(roomId)).map((s) => s.debtor_username)).toEqual(["cat"]);
  });

  it("also settles a Marked-paid Share", async () => {
    const { ben, cat, roomId, catShare } = await setup();
    await cat.markPaid(catShare.id);
    await settle(ben, catShare.id);
    expect((await cat.myShares(roomId)).find((s) => s.id === catShare.id)?.status).toBe("settled");
    expect(await ben.awaitingConfirmation(roomId)).toEqual([]);
  });

  it("settles only the chosen Share, and the Bill settles once all are", async () => {
    const { ben, roomId, billId, catShare, danShare } = await setup();
    await settle(ben, catShare.id);
    const status = async () => (await ben.run("select status from public.room_bills($1) where id = $2", [roomId, billId])).rows[0].status;
    expect(await status()).toBe("open");
    await settle(ben, danShare.id);
    expect(await status()).toBe("settled");
  });

  it("is refused for anyone but the Payer, the debtor, the Creator and Moderators included", async () => {
    const { ana, cat, dan, catShare } = await setup();
    await expect(settle(cat, catShare.id)).rejects.toThrow(/Only the Payer/);
    await expect(settle(dan, catShare.id)).rejects.toThrow(/Only the Payer/);
    await expect(settle(ana, catShare.id)).rejects.toThrow(/Only the Payer/);
  });

  it("is refused for an already Settled Share, and settling blocks voiding the Bill", async () => {
    const { ben, catShare, billId } = await setup();
    await settle(ben, catShare.id);
    await expect(settle(ben, catShare.id)).rejects.toThrow(/already settled/);
    await expect(ben.voidBill(billId)).rejects.toThrow(/Settled/i);
  });

  it("is refused for a Share on a Voided Bill", async () => {
    const { ben, billId, catShare } = await setup();
    await ben.voidBill(billId);
    await expect(settle(ben, catShare.id)).rejects.toThrow(/cancelled/);
  });

  it("writes the Audit log", async () => {
    const { ben, roomId, catShare } = await setup();
    await settle(ben, catShare.id);
    const { rows } = await ben.run("select event_type, actor_username, target_username from public.room_audit_log($1) where event_type = 'share_settled'", [roomId]);
    expect(rows).toEqual([{ event_type: "share_settled", actor_username: "ben", target_username: "cat" }]);
  });

  it("gives a Payer-settled Share a settled time, so it sorts with the rest of the history", async () => {
    const { ben, roomId, catShare, danShare } = await setup();
    await ben.run("select public.settle_share($1)", [catShare.id]);
    await ben.run("select public.settle_share($1)", [danShare.id]);
    for (const fn of ["settled_shares", "settled_history"]) {
      const { rows } = await ben.run(`select id, settled_at from public.${fn}($1)`, [roomId]);
      expect(rows.length).toBe(2);
      expect(rows.every((r) => r.settled_at !== null), fn).toBe(true);
      expect(rows.map((r) => Number(r.id))).toEqual([danShare.id, catShare.id]); // newest settlement first
    }
  });

  it("is refused to someone outside the Room", async () => {
    const { catShare } = await setup();
    const eve = await db.createAccountNamed("eve");
    await expect(settle(eve, catShare.id)).rejects.toThrow(/no such Share/);
  });
});

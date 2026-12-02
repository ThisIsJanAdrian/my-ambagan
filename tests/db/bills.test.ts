import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "./harness";
import { splitAmounts } from "../../src/lib/split";

let db: Db;
beforeEach(async () => {
  db = await Db.open();
});
afterEach(async () => {
  await db.close();
});

/** A Room with a Creator (ana) and two Members (ben, cat). */
async function setup() {
  const ana = await db.createAccountNamed("ana");
  const ben = await db.createAccountNamed("ben");
  const cat = await db.createAccountNamed("cat");
  const roomId = await ana.createRoom();
  await ben.joinRoom(roomId);
  await cat.joinRoom(roomId);
  return { ana, ben, cat, roomId };
}

const shareCount = async (roomId: string) =>
  Number((await db.superuser("select count(*)::int as n from public.shares s join public.bills b on b.id = s.bill_id where b.room_id = $1", [roomId])).rows[0].n);

describe("posting a Bill as the Creator", () => {
  it("takes effect at once and creates one Unpaid Share per debtor, never for the Payer", async () => {
    const { ana, ben, cat, roomId } = await setup();
    await ana.postBill(roomId, { title: "Dinner", description: "Pizza night", amount: 300 });
    expect(await ben.myShares(roomId)).toMatchObject([{ payer_username: "ana", title: "Dinner", amount: 100, status: "unpaid" }]);
    expect(await cat.myShares(roomId)).toHaveLength(1);
    expect(await ana.myShares(roomId)).toEqual([]);
    expect(await shareCount(roomId)).toBe(2);
  });

  it("splits equally in whole pesos with the remainder going to the Payer", async () => {
    const { ana, ben, cat, roomId } = await setup();
    await ana.postBill(roomId, { title: "Taxi", amount: 100 });
    // 100 / 3 = 33 each, remainder 1 stays with the Payer.
    expect((await ben.myShares(roomId))[0].amount).toBe(33);
    expect((await cat.myShares(roomId))[0].amount).toBe(33);
  });

  it("lets the Payer edit individual amounts", async () => {
    const { ana, ben, cat, roomId } = await setup();
    await ana.postBill(roomId, {
      title: "Groceries",
      amount: 100,
      shares: [
        { username: "ana", amount: 10 },
        { username: "ben", amount: 70 },
        { username: "cat", amount: 20 },
      ],
    });
    expect((await ben.myShares(roomId))[0].amount).toBe(70);
    expect((await cat.myShares(roomId))[0].amount).toBe(20);
  });

  it("can put the whole leftover on one chosen Member", async () => {
    const { ana, ben, cat, roomId } = await setup();
    await ana.postBill(roomId, {
      title: "Snacks",
      amount: 100,
      shares: [
        { username: "ben", amount: 34 },
        { username: "cat", amount: 33 },
        { username: "ana", amount: 33 },
      ],
    });
    expect((await ben.myShares(roomId))[0].amount).toBe(34);
    expect((await cat.myShares(roomId))[0].amount).toBe(33);
  });

  it("can leave a Member off the checklist", async () => {
    const { ana, ben, cat, roomId } = await setup();
    await ana.postBill(roomId, { title: "Coffee", amount: 100, shares: [{ username: "ben", amount: 50 }, { username: "ana", amount: 50 }] });
    expect(await ben.myShares(roomId)).toHaveLength(1);
    expect(await cat.myShares(roomId)).toHaveLength(0);
  });

  it("writes the posting to the Audit log", async () => {
    const { ana, roomId } = await setup();
    await ana.postBill(roomId, { title: "Dinner", amount: 300 });
    const types = (await ana.auditLog(roomId)).map((e) => e.event_type);
    expect(types[0]).toBe("bill_posted");
  });
});

describe("the sum check and other refusals", () => {
  it("refuses unless the amounts add up to the total", async () => {
    const { ana, roomId } = await setup();
    await expect(
      ana.postBill(roomId, { title: "Dinner", amount: 100, shares: [{ username: "ben", amount: 40 }, { username: "ana", amount: 50 }] }),
    ).rejects.toThrow(/add up to 90, not the total of 100/i);
    await expect(
      ana.postBill(roomId, { title: "Dinner", amount: 100, shares: [{ username: "ben", amount: 70 }, { username: "ana", amount: 50 }] }),
    ).rejects.toThrow(/add up to 120/i);
    expect(await shareCount(roomId)).toBe(0);
  });

  it("refuses a missing title and a non-positive or fractional amount", async () => {
    const { ana, roomId } = await setup();
    await expect(ana.postBill(roomId, { title: "   ", amount: 100 })).rejects.toThrow(/title/i);
    await expect(ana.postBill(roomId, { title: "x", amount: 0 })).rejects.toThrow(/positive whole/i);
    await expect(ana.postBill(roomId, { title: "x", amount: -5 })).rejects.toThrow(/positive whole/i);
    await expect(ana.run("select public.post_bill($1, 'x', null, 10.5)", [roomId])).rejects.toThrow();
    await expect(
      ana.run(`select public.post_bill($1, 'x', null, 10, '[{"username":"ben","amount":5.5},{"username":"ana","amount":4.5}]'::jsonb)`, [roomId]),
    ).rejects.toThrow(/whole number/i);
  });

  it("refuses people who are not Members at posting time, duplicates and zero-peso debtors", async () => {
    const { ana, ben, roomId } = await setup();
    const eve = await db.createAccountNamed("eve");
    await expect(ana.postBill(roomId, { title: "x", amount: 100, shares: [{ username: "eve", amount: 100 }] })).rejects.toThrow(/not a member/i);
    await expect(eve.postBill(roomId, { title: "x", amount: 100 })).rejects.toThrow(/not a member/i);
    await expect(
      ana.postBill(roomId, { title: "x", amount: 100, shares: [{ username: "ben", amount: 50 }, { username: "ben", amount: 50 }] }),
    ).rejects.toThrow(/only once/i);
    await expect(
      ana.postBill(roomId, { title: "x", amount: 100, shares: [{ username: "ben", amount: 100 }, { username: "cat", amount: 0 }] }),
    ).rejects.toThrow(/owe nothing/i);
    await ben.leaveRoom(roomId);
    await expect(ana.postBill(roomId, { title: "x", amount: 100, shares: [{ username: "ben", amount: 100 }] })).rejects.toThrow(/not a member/i);
  });

  it("refuses a Bill nobody owes", async () => {
    const { ana, roomId } = await setup();
    await expect(ana.postBill(roomId, { title: "x", amount: 100, shares: [{ username: "ana", amount: 100 }] })).rejects.toThrow(/at least one other/i);
    const solo = await db.createAccountNamed("solo");
    const soloRoom = await solo.createRoom();
    await expect(solo.postBill(soloRoom, { title: "x", amount: 100 })).rejects.toThrow(/at least one other/i);
  });
});

describe("who is charged", () => {
  it("does not charge a Member who joins after posting", async () => {
    const { ana, roomId } = await setup();
    await ana.postBill(roomId, { title: "Dinner", amount: 300 });
    const dan = await db.createAccountNamed("dan");
    await dan.joinRoom(roomId);
    expect(await dan.myShares(roomId)).toEqual([]);
    expect(await shareCount(roomId)).toBe(2);
  });

  it("only shows a debtor their own Shares, and only to current Members", async () => {
    const { ana, ben, roomId } = await setup();
    const dinner = await ana.postBill(roomId, { title: "Dinner", amount: 300 });
    expect(await ben.myShares(roomId)).toHaveLength(1);
    await ana.voidBill(dinner); // an unsettled Share would block leaving (#014)
    await ben.leaveRoom(roomId);
    expect(await ben.myShares(roomId)).toEqual([]);
  });

  it("keeps Bills and Shares out of direct table access", async () => {
    const { ana, roomId } = await setup();
    await ana.postBill(roomId, { title: "Dinner", amount: 300 });
    await expect(ana.run("select * from public.shares")).rejects.toThrow(/permission denied/i);
    await expect(ana.run("select * from public.bills")).rejects.toThrow(/permission denied/i);
  });
});

describe("posting as a regular Member", () => {
  it("takes effect at once too: no approval step, Shares appear and only the posting is logged", async () => {
    const { ana, ben, cat, roomId } = await setup();
    await ben.postBill(roomId, { title: "Lunch", amount: 300 });
    expect(await cat.myShares(roomId)).toMatchObject([{ payer_username: "ben", title: "Lunch", amount: 100, status: "unpaid" }]);
    expect(await shareCount(roomId)).toBe(2);
    const types = (await ana.auditLog(roomId)).map((e) => e.event_type);
    expect(types[0]).toBe("bill_posted");
    expect(types).not.toContain("bill_approved");
  });
});

describe("default split agrees with the form", () => {
  it("post_bill's equal split matches splitAmounts, remainder on the Payer", async () => {
    const ana = await db.createAccountNamed("ana");
    const ben = await db.createAccountNamed("ben");
    const cat = await db.createAccountNamed("cat");
    const roomId = await ana.createRoom();
    for (const m of [ben, cat]) await m.joinRoom(roomId);
    await ana.postBill(roomId, { title: "Dinner", amount: 100 });
    const expected = splitAmounts({ total: 100, ticked: ["ana", "ben", "cat"], payer: "ana", edited: {} });
    const mine = async (who: typeof ben) => (await who.myShares(roomId))[0].amount;
    expect([await mine(ben), await mine(cat)]).toEqual([expected.ben, expected.cat]);
  });
});

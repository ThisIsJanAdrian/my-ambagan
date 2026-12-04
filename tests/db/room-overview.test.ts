import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Account } from "./harness";

let db: Db;
beforeEach(async () => {
  db = await Db.open();
});
afterEach(async () => {
  await db.close();
});

const split = (...entries: [string, number][]) => entries.map(([username, amount]) => ({ username, amount }));

/** What a Room's Home shows for this Account, from Home's own RPCs. */
async function home(a: Account, roomId: string) {
  const net = (await a.roomBalances(roomId)).reduce((sum, b) => sum + b.net, 0);
  const action = (await a.myShares(roomId)).filter((s) => s.status === "unpaid").length + (await a.awaitingConfirmation(roomId)).length;
  return { room_id: roomId, net, action_count: action };
}

async function setup() {
  const ana = await db.createAccountNamed("ana");
  const ben = await db.createAccountNamed("ben");
  const cat = await db.createAccountNamed("cat");
  const r1 = await ana.createRoom();
  const r2 = await ben.createRoom();
  for (const m of [ben, cat]) await m.joinRoom(r1);
  await ana.joinRoom(r2);
  return { ana, ben, cat, r1, r2 };
}

describe("room overview", () => {
  it("matches each Room's Home for net and Needs your action, per Room", async () => {
    const { ana, ben, cat, r1, r2 } = await setup();
    await ana.postBill(r1, { title: "Dinner", amount: 300, shares: split(["ana", 100], ["ben", 100], ["cat", 100]) });
    await ben.postBill(r1, { title: "Taxi", amount: 80, shares: split(["ben", 40], ["ana", 40]) });
    await ben.postBill(r2, { title: "Lunch", amount: 50, shares: split(["ben", 25], ["ana", 25]) });
    const [dinner] = (await cat.myShares(r1));
    await cat.markPaid(dinner.id);
    for (const a of [ana, ben, cat]) {
      const expected = [];
      for (const r of [r1, r2]) if ((await a.roomOverview()).some((o) => o.room_id === r)) expected.push(await home(a, r));
      const byId = (x: { room_id: string }, y: { room_id: string }) => (x.room_id < y.room_id ? -1 : 1);
      expect((await a.roomOverview()).sort(byId)).toEqual(expected.sort(byId));
    }
    // ana: owed 200 on Dinner, owes 40 for Taxi, owes 25 in r2.
    expect(await ana.roomOverview()).toContainEqual({ room_id: r1, net: 160, action_count: 2 });
  });

  it("leaves out Rooms I left, was kicked from, or that were deleted", async () => {
    const { ana, ben, cat, r1, r2 } = await setup();
    await cat.leaveRoom(r1);
    expect((await cat.roomOverview()).map((o) => o.room_id)).toEqual([]);
    await ana.kick(r1, "ben");
    expect((await ben.roomOverview()).map((o) => o.room_id)).toEqual([r2]);
    await ben.run("select public.delete_room($1)", [r2]);
    expect(await ben.roomOverview()).toEqual([]);
    expect((await ana.roomOverview()).map((o) => o.room_id)).toEqual([r1]);
  });

  it("exposes nothing about Rooms I am not in", async () => {
    const { ana, r1 } = await setup();
    const zed = await db.createAccountNamed("zed");
    await ana.postBill(r1, { title: "Dinner", amount: 100, shares: split(["ana", 50], ["ben", 50]) });
    expect(await zed.roomOverview()).toEqual([]);
  });
});

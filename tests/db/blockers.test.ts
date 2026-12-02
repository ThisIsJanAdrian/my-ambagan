import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "./harness";

let db: Db;
beforeEach(async () => {
  db = await Db.open();
});
afterEach(async () => {
  await db.close();
});

/** ana (Creator), ben, cat, dan. ben pays a 200 "Lunch": cat owes 100. dan has no Shares. */
async function setup() {
  const ana = await db.createAccountNamed("ana");
  const ben = await db.createAccountNamed("ben");
  const cat = await db.createAccountNamed("cat");
  const dan = await db.createAccountNamed("dan");
  const roomId = await ana.createRoom();
  for (const m of [ben, cat, dan]) await m.joinRoom(roomId);
  await ben.postBill(roomId, { title: "Lunch", amount: 200, shares: [{ username: "ben", amount: 100 }, { username: "cat", amount: 100 }] });
  const [catShare] = await cat.myShares(roomId);
  return { ana, ben, cat, dan, roomId, catShare };
}

const leaveBlocker = async (who: { run: (t: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> }, roomId: string) =>
  (await who.run("select public.leave_blocker($1) as b", [roomId])).rows[0].b as string | null;
const kickBlocker = async (who: { run: (t: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> }, roomId: string, username: string) =>
  (await who.run("select public.kick_blocker($1, $2) as b", [roomId, username])).rows[0].b as string | null;

describe("leave_blocker", () => {
  it("gives the same reason leave_room would, for a debtor and for a Payer", async () => {
    const { cat, ben, roomId } = await setup();
    expect(await leaveBlocker(cat, roomId)).toMatch(/cannot leave.*unsettled.*Lunch/i);
    expect(await leaveBlocker(ben, roomId)).toMatch(/cannot leave.*unsettled.*Lunch/i);
    const reason = await leaveBlocker(cat, roomId);
    await expect(cat.leaveRoom(roomId)).rejects.toThrow(reason!);
  });

  it("is null for a Member with no Shares, and once the Share is Settled", async () => {
    const { cat, ben, dan, roomId, catShare } = await setup();
    expect(await leaveBlocker(dan, roomId)).toBeNull();
    await cat.markPaid(catShare.id);
    expect(await leaveBlocker(cat, roomId)).not.toBeNull(); // Marked paid still blocks
    await ben.confirmPaid(catShare.id);
    expect(await leaveBlocker(cat, roomId)).toBeNull();
  });

  it("says nothing to someone who is not in the Room", async () => {
    const { roomId } = await setup();
    const outsider = await db.createAccountNamed("eve");
    expect(await leaveBlocker(outsider, roomId)).toBeNull();
  });
});

describe("kick_blocker", () => {
  it("gives the same reason kick_member would", async () => {
    const { ana, roomId } = await setup();
    const reason = await kickBlocker(ana, roomId, "cat");
    expect(reason).toMatch(/unsettled.*Lunch.*Void the relevant Bills/i);
    await expect(ana.kick(roomId, "cat")).rejects.toThrow(reason!);
  });

  it("is null for a Member with no Shares or an unknown name", async () => {
    const { ana, roomId } = await setup();
    expect(await kickBlocker(ana, roomId, "dan")).toBeNull();
    expect(await kickBlocker(ana, roomId, "nobody")).toBeNull();
  });

  it("says nothing to someone who is not in the Room", async () => {
    const { roomId } = await setup();
    const outsider = await db.createAccountNamed("eve");
    expect(await kickBlocker(outsider, roomId, "cat")).toBeNull();
  });
});

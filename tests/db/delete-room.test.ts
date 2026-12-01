import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "./harness";

let db: Db;
beforeEach(async () => {
  db = await Db.open();
});
afterEach(async () => {
  await db.close();
});

/** ana (Creator), mod (Moderator), ben, cat. A Bill with a marked Share, so every table has rows. */
async function setup() {
  const ana = await db.createAccountNamed("ana");
  const mod = await db.createAccountNamed("mod");
  const ben = await db.createAccountNamed("ben");
  const cat = await db.createAccountNamed("cat");
  const roomId = await ana.createRoom();
  for (const m of [mod, ben, cat]) await m.joinRoom(roomId);
  await ana.promote(roomId, "mod");
  await ben.postBill(roomId, { title: "Lunch", amount: 200, shares: [{ username: "ben", amount: 100 }, { username: "cat", amount: 100 }] });
  const [share] = await cat.myShares(roomId);
  await cat.markPaid(share.id);
  return { ana, mod, ben, cat, roomId };
}

const deleteRoom = (a: { run: (t: string, p?: unknown[]) => Promise<unknown> }, roomId: string) =>
  a.run("select public.delete_room($1)", [roomId]);

const count = async (table: string, where = "true", params: unknown[] = []) =>
  Number((await db.superuser(`select count(*) as n from public.${table} where ${where}`, params)).rows[0].n);

describe("deleting a Room", () => {
  it("is refused for a Moderator and a regular Member", async () => {
    const { mod, ben, roomId } = await setup();
    await expect(deleteRoom(mod, roomId)).rejects.toThrow(/only the Creator/i);
    await expect(deleteRoom(ben, roomId)).rejects.toThrow(/only the Creator/i);
    expect(await count("rooms", "id = $1", [roomId])).toBe(1);
  });

  it("is refused for someone outside the Room", async () => {
    const { roomId } = await setup();
    const zed = await db.createAccountNamed("zed");
    await expect(deleteRoom(zed, roomId)).rejects.toThrow(/not a Member/i);
    expect(await count("rooms", "id = $1", [roomId])).toBe(1);
  });

  it("removes the Room, Members, Bills, Shares, payment records and Audit log", async () => {
    const { ana, roomId } = await setup();
    await deleteRoom(ana, roomId);
    expect(await count("rooms", "id = $1", [roomId])).toBe(0);
    expect(await count("room_members", "room_id = $1", [roomId])).toBe(0);
    expect(await count("bills", "room_id = $1", [roomId])).toBe(0);
    expect(await count("audit_log", "room_id = $1", [roomId])).toBe(0);
    expect(await count("shares", "bill_id not in (select id from public.bills)")).toBe(0);
    expect(await count("share_payments", "share_id not in (select id from public.shares)")).toBe(0);
  });

  it("makes the Room disappear for other Members and its ID stop existing", async () => {
    const { ana, ben, cat, roomId } = await setup();
    await deleteRoom(ana, roomId);
    for (const m of [ben, cat]) {
      expect((await m.run("select id from public.rooms")).rows).toEqual([]);
    }
    expect((await ben.tryJoin(roomId)).outcome).not.toMatch(/joined|already_member/);
  });

  it("does not affect other Rooms or any Account", async () => {
    const { ana, ben, cat, roomId } = await setup();
    const other = await ben.createRoom();
    await cat.joinRoom(other);
    await ben.postBill(other, { title: "Snacks", amount: 50 });
    const accounts = await count("accounts");
    await deleteRoom(ana, roomId);
    expect(await count("accounts")).toBe(accounts);
    expect(await count("rooms", "id = $1", [other])).toBe(1);
    expect(await count("bills", "room_id = $1", [other])).toBe(1);
    expect((await ben.auditLog(other)).length).toBeGreaterThan(0);
  });

  it("is the only way to remove Audit log entries", async () => {
    const { ana, roomId } = await setup();
    await expect(db.superuser("delete from public.audit_log where room_id = $1", [roomId])).rejects.toThrow(/append-only/i);
    await expect(db.superuser("update public.audit_log set event_type = 'x'")).rejects.toThrow(/append-only/i);
    await expect(db.superuser("truncate public.audit_log")).rejects.toThrow(/append-only/i);
    await deleteRoom(ana, roomId);
  });
});

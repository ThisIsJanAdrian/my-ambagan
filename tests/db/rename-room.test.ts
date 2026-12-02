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
  const mod = await db.createAccountNamed("mod");
  const ben = await db.createAccountNamed("ben");
  const roomId = await ana.createRoom();
  await mod.joinRoom(roomId);
  await ben.joinRoom(roomId);
  await ana.promote(roomId, "mod");
  return { ana, mod, ben, roomId };
}

const rename = (who: { run: (t: string, p?: unknown[]) => Promise<unknown> }, roomId: string, name: string | null) =>
  who.run("select public.rename_room($1, $2)", [roomId, name]);
const nameOf = async (who: { run: (t: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> }, roomId: string) =>
  (await who.run("select name from public.rooms where id = $1", [roomId])).rows[0].name as string | null;

describe("rename_room", () => {
  it("lets the Creator name a Room, and every Member sees the name", async () => {
    const { ana, ben, roomId } = await setup();
    expect(await nameOf(ben, roomId)).toBeNull();
    await rename(ana, roomId, "  Boracay trip ");
    expect(await nameOf(ben, roomId)).toBe("Boracay trip");
  });

  it("clears the name when given a blank one", async () => {
    const { ana, roomId } = await setup();
    await rename(ana, roomId, "Boracay trip");
    await rename(ana, roomId, "   ");
    expect(await nameOf(ana, roomId)).toBeNull();
  });

  it("refuses a Moderator and a regular Member", async () => {
    const { mod, ben, roomId } = await setup();
    await expect(rename(mod, roomId, "Mine now")).rejects.toThrow(/Only the Creator/);
    await expect(rename(ben, roomId, "Mine now")).rejects.toThrow(/Only the Creator/);
  });

  it("refuses a name over 40 characters", async () => {
    const { ana, roomId } = await setup();
    await expect(rename(ana, roomId, "x".repeat(41))).rejects.toThrow(/at most 40/);
  });

  it("is recorded in the Audit log", async () => {
    const { ana, roomId } = await setup();
    await rename(ana, roomId, "Boracay trip");
    const { rows } = await ana.run("select event_type from public.room_audit_log($1)", [roomId]);
    expect(rows.map((r) => r.event_type)).toContain("room_renamed");
  });
});

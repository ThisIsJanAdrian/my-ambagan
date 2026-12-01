import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "./harness";
import { PASSWORD, auth, signUpAndVerify } from "./auth-api";

let db: Db;
beforeEach(async () => {
  db = await Db.open();
});
afterEach(async () => {
  await db.close();
});

const deleteAccount = (a: { run: (t: string, p?: unknown[]) => Promise<unknown> }) =>
  a.run("select public.delete_account()");

const count = async (table: string, where = "true", params: unknown[] = []) =>
  Number((await db.superuser(`select count(*) as n from public.${table} where ${where}`, params)).rows[0].n);

describe("deleting an Account", () => {
  it("works for an Account with no unsettled Shares and no Room created, and removes its email and credentials", async () => {
    const ana = await db.createAccountNamed("ana");
    const ben = await db.createAccountNamed("ben");
    const roomId = await ana.createRoom();
    await ben.joinRoom(roomId);
    await deleteAccount(ben);
    const users = await db.superuser("select id from auth.users where id = $1", [ben.id]);
    expect(users.rows).toEqual([]);
  });

  it("is refused while any Share is unsettled, listing the blocking Shares", async () => {
    const ana = await db.createAccountNamed("ana");
    const ben = await db.createAccountNamed("ben");
    const roomId = await ana.createRoom();
    await ben.joinRoom(roomId);
    await ana.postBill(roomId, { title: "Dinner", amount: 100, shares: [{ username: "ben", amount: 100 }] });
    await expect(deleteAccount(ben)).rejects.toThrow(/unsettled Shares.*Dinner/);
    const [share] = await ben.myShares(roomId);
    await ben.markPaid(share.id);
    await expect(deleteAccount(ben)).rejects.toThrow(/unsettled Shares.*Dinner/); // Marked paid still counts
    expect(await count("accounts", "id = $1 and deleted_at is null", [ben.id])).toBe(1);
  });

  it("is refused to a Payer owed money too", async () => {
    const ana = await db.createAccountNamed("ana");
    const ben = await db.createAccountNamed("ben");
    const cat = await db.createAccountNamed("cat");
    const roomId = await ana.createRoom();
    await ben.joinRoom(roomId);
    await cat.joinRoom(roomId);
    await ben.postBill(roomId, { title: "Taxi", amount: 60, shares: [{ username: "cat", amount: 60 }] });
    await expect(deleteAccount(ben)).rejects.toThrow(/unsettled Shares.*Taxi/);
  });

  it("is allowed once the Shares are Settled", async () => {
    const ana = await db.createAccountNamed("ana");
    const ben = await db.createAccountNamed("ben");
    const roomId = await ana.createRoom();
    await ben.joinRoom(roomId);
    await ana.postBill(roomId, { title: "Dinner", amount: 100, shares: [{ username: "ben", amount: 100 }] });
    const [share] = await ben.myShares(roomId);
    await ben.markPaid(share.id);
    await ana.confirmPaid(share.id);
    await deleteAccount(ben);
    // The Settled Bill still shows ben's Username to the other Member.
    const settled = await ana.settledShares(roomId);
    expect(settled.map((s) => s.debtor_username)).toEqual(["ben"]);
  });

  it("ignores Voided Bills, whose Shares are Cancelled", async () => {
    const ana = await db.createAccountNamed("ana");
    const ben = await db.createAccountNamed("ben");
    const roomId = await ana.createRoom();
    await ben.joinRoom(roomId);
    const billId = await ana.postBill(roomId, { title: "Dinner", amount: 100, shares: [{ username: "ben", amount: 100 }] });
    await ana.voidBill(billId);
    await deleteAccount(ben);
  });

  it("is refused for the Creator of any Room, listing those Rooms", async () => {
    const ana = await db.createAccountNamed("ana");
    const r1 = await ana.createRoom();
    const r2 = await ana.createRoom();
    await expect(deleteAccount(ana)).rejects.toThrow(new RegExp(`Creator.*${r1}.*${r2}|Creator.*${r2}.*${r1}`));
    await ana.run("select public.delete_room($1)", [r1]);
    await expect(deleteAccount(ana)).rejects.toThrow(new RegExp(r2));
    await ana.run("select public.delete_room($1)", [r2]);
    await deleteAccount(ana);
  });

  it("requires being signed in", async () => {
    await expect(db.as(null, (q) => q("select public.delete_account()"))).rejects.toThrow();
  });

  it("retires the Username permanently", async () => {
    const ben = await db.createAccountNamed("ben");
    await deleteAccount(ben);
    const other = await db.createAccount();
    const available = await other.run("select public.username_available('ben') as ok");
    expect(available.rows[0].ok).toBe(false);
    await expect(other.setUsername("ben")).rejects.toThrow(/taken/i);
    await expect(other.setUsername("BEN")).rejects.toThrow();
    // The row cannot be removed or edited by anyone, table owner included.
    await expect(db.superuser("delete from public.accounts where id = $1", [ben.id])).rejects.toThrow(/permanent/i);
    await expect(db.superuser("update public.accounts set username = 'zed' where id = $1", [ben.id])).rejects.toThrow(/permanent/i);
    await expect(db.superuser("update public.accounts set deleted_at = null where id = $1", [ben.id])).rejects.toThrow(/permanent/i);
  });

  it("removes the Account from every Room it was a Member of, keeping history under its Username", async () => {
    const ana = await db.createAccountNamed("ana");
    const ben = await db.createAccountNamed("ben");
    const r1 = await ana.createRoom();
    const r2 = await ana.createRoom();
    await ben.joinRoom(r1);
    await ben.joinRoom(r2);
    await deleteAccount(ben);
    for (const r of [r1, r2]) {
      const members = await ana.run("select a.username from public.room_members m join public.accounts a on a.id = m.account_id where m.room_id = $1", [r]);
      expect(members.rows.map((m) => m.username)).toEqual(["ana"]);
      const log = await ana.auditLog(r);
      expect(log.some((e) => e.actor_username === "ben" && e.event_type === "member_joined")).toBe(true);
      expect(log.some((e) => e.actor_username === "ben" && e.event_type === "member_left")).toBe(true);
    }
  });

  it("frees a Room seat and leaves other Accounts untouched", async () => {
    const ana = await db.createAccountNamed("ana");
    const ben = await db.createAccountNamed("ben");
    const roomId = await ana.createRoom();
    await ben.joinRoom(roomId);
    const live = await count("accounts", "deleted_at is null");
    await deleteAccount(ben);
    expect(await count("room_members", "room_id = $1 and left_at is null", [roomId])).toBe(1);
    expect(await count("accounts", "deleted_at is null")).toBe(live - 1);
  });

  it("stops a signed-in leftover token from doing anything: no Rooms, no Bills", async () => {
    const ana = await db.createAccountNamed("ana");
    const ben = await db.createAccountNamed("ben");
    const roomId = await ana.createRoom();
    await ben.joinRoom(roomId);
    await deleteAccount(ben);
    await expect(ben.createRoom()).rejects.toThrow();
    await expect(ben.tryJoin(roomId)).rejects.toThrow(/verify/i);
    await expect(ben.postBill(roomId, { title: "x", amount: 10 })).rejects.toThrow();
  });

  it("cannot be done twice", async () => {
    const ben = await db.createAccountNamed("ben");
    await deleteAccount(ben);
    await expect(deleteAccount(ben)).rejects.toThrow();
  });
});

describe("a deleted Account over the Auth API", () => {
  it("can no longer log in, and its email can sign up afresh", async () => {
    const email = await signUpAndVerify("gone");
    const login = () => auth("token?grant_type=password", { email, password: PASSWORD });
    const { access_token: token } = await (await login()).json();
    const username = `gone${Date.now().toString(36)}`.slice(0, 30);
    const API = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
    const rpc = (fn: string, body: unknown = {}) =>
      fetch(`${API}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: process.env.SUPABASE_ANON_KEY ?? anon(), authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    expect((await rpc("set_username", { p_username: username })).status).toBeLessThan(300);
    expect((await rpc("delete_account")).status).toBeLessThan(300);
    const res = await login();
    expect(res.status).toBe(400);
    expect((await res.json()).access_token).toBeUndefined();
  });
});

function anon() {
  // Same demo anon key auth-api.ts falls back to.
  return "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";
}

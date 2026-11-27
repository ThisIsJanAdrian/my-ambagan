import { randomUUID } from "node:crypto";
import pg from "pg";

const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

/**
 * The single test seam (ADR 0002): the database API, called as different
 * authenticated Accounts against a real local Postgres.
 * Each test runs in a transaction that is rolled back afterwards.
 */
export class Db {
  private constructor(private client: pg.Client) {}

  static async open(): Promise<Db> {
    const client = new pg.Client({ connectionString: DB_URL });
    await client.connect();
    await client.query("begin");
    return new Db(client);
  }

  async close() {
    await this.client.query("rollback");
    await this.client.end();
  }

  /** Run a statement as the table owner (bypasses grants and RLS; triggers still fire). */
  async superuser(text: string, params?: unknown[]) {
    const sp = `sp_${randomUUID().replace(/-/g, "")}`;
    await this.client.query(`savepoint ${sp}`);
    try {
      return await this.client.query(text, params);
    } finally {
      await this.client.query(`rollback to savepoint ${sp}`);
    }
  }

  /** Run a statement as the table owner and keep its changes for the rest of the test (test setup). */
  async keep(text: string, params?: unknown[]) {
    return this.client.query(text, params);
  }

  /** Create an Account the way Supabase Auth does (row in auth.users). */
  async createAccount(opts: { email?: string; verified?: boolean } = {}): Promise<Account> {
    const id = randomUUID();
    const email = opts.email ?? `${id}@example.test`;
    await this.client.query(
      `insert into auth.users (id, email, aud, role, email_confirmed_at)
       values ($1, $2, 'authenticated', 'authenticated', $3)`,
      [id, email, opts.verified === false ? null : new Date()],
    );
    return new Account(this, id, email);
  }

  /** Create a verified Account that has already chosen its Username. */
  async createAccountNamed(username: string): Promise<Account> {
    const account = await this.createAccount();
    await account.setUsername(username);
    return account;
  }

  /**
   * Run `fn` as the given authenticated Account (or anonymous when null).
   * Changes persist for the rest of the test unless `fn` throws, in which
   * case this call's changes are undone.
   */
  async as<T>(id: string | null, fn: (q: Query) => Promise<T>): Promise<T> {
    const sp = `sp_${randomUUID().replace(/-/g, "")}`;
    await this.client.query(`savepoint ${sp}`);
    try {
      await this.client.query(`set local role ${id ? "authenticated" : "anon"}`);
      await this.client.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify(id ? { sub: id, role: "authenticated" } : { role: "anon" }),
      ]);
      const result = await fn((text, params) => this.client.query(text, params));
      await this.client.query("reset role");
      await this.client.query(`release savepoint ${sp}`);
      return result;
    } catch (e) {
      await this.client.query(`rollback to savepoint ${sp}`);
      await this.client.query("reset role");
      throw e;
    }
  }
}

export type Query = (text: string, params?: unknown[]) => Promise<pg.QueryResult>;

export class Account {
  constructor(
    private db: Db,
    readonly id: string,
    readonly email: string,
  ) {}

  /** Run a statement as this Account. */
  async run(text: string, params?: unknown[]) {
    return this.db.as(this.id, (q) => q(text, params));
  }

  async setUsername(username: string) {
    return this.run("select public.set_username($1)", [username]);
  }

  /** Create a Room as this Account; returns its Room ID. */
  async createRoom(): Promise<string> {
    const { rows } = await this.run("select public.create_room() as room_id");
    return rows[0].room_id;
  }

  /** Call join_room as this Account; returns the outcome and message without throwing on refusals. */
  async tryJoin(roomId: string): Promise<{ outcome: string; message: string }> {
    const { rows } = await this.run("select outcome, message from public.join_room($1)", [roomId]);
    return rows[0];
  }

  /** Join a Room as this Account; throws the refusal message if the join is refused. */
  async joinRoom(roomId: string): Promise<string> {
    const { outcome, message } = await this.tryJoin(roomId);
    if (!["joined", "rejoined", "already_member"].includes(outcome)) throw new Error(message);
    return outcome;
  }

  /** Leave a Room as this Account. */
  async leaveRoom(roomId: string) {
    return this.run("select public.leave_room($1)", [roomId]);
  }

  /** Promote a Member (by Username) to Moderator as this Account. */
  async promote(roomId: string, username: string) {
    return this.run("select public.promote_member($1, $2)", [roomId, username]);
  }

  /** Demote this Account from Moderator to regular Member. */
  async demoteSelf(roomId: string) {
    return this.run("select public.demote_self($1)", [roomId]);
  }

  /** Kick a Member (by Username) out of a Room as this Account. */
  async kick(roomId: string, username: string) {
    return this.run("select public.kick_member($1, $2)", [roomId, username]);
  }

  /** Post a Bill as this Account; returns the Bill id. Without `shares`, the split is equal among all current Members. */
  async postBill(
    roomId: string,
    bill: { title: string; description?: string | null; amount: number; shares?: { username: string; amount: number }[] },
  ): Promise<number> {
    const { rows } = await this.run("select public.post_bill($1, $2, $3, $4, $5::jsonb) as id", [
      roomId,
      bill.title,
      bill.description ?? null,
      bill.amount,
      bill.shares ? JSON.stringify(bill.shares) : null,
    ]);
    return Number(rows[0].id);
  }

  /** Approve a Pending Bill as this Account. */
  async approveBill(billId: number) {
    return this.run("select public.approve_bill($1)", [billId]);
  }

  /** Reject a Pending Bill as this Account, with an optional note. */
  async rejectBill(billId: number, note?: string | null) {
    return this.run("select public.reject_bill($1, $2)", [billId, note ?? null]);
  }

  /** Edit this Account's own Pending Bill. */
  async editBill(
    billId: number,
    bill: { title: string; description?: string | null; amount: number; shares?: { username: string; amount: number }[] },
  ) {
    return this.run("select public.edit_bill($1, $2, $3, $4, $5::jsonb)", [
      billId,
      bill.title,
      bill.description ?? null,
      bill.amount,
      bill.shares ? JSON.stringify(bill.shares) : null,
    ]);
  }

  /** Withdraw this Account's own Pending Bill. */
  async withdrawBill(billId: number) {
    return this.run("select public.withdraw_bill($1)", [billId]);
  }

  /** The Pending Bills awaiting approval in a Room, oldest first (Creator or Moderator only). */
  async pendingBills(roomId: string): Promise<{ id: number; payer_username: string; title: string; amount: number; shares: { username: string; amount: number }[] }[]> {
    const { rows } = await this.run("select id, payer_username, title, amount, shares from public.pending_bills($1)", [roomId]);
    return rows.map((r) => ({ ...r, id: Number(r.id) }));
  }

  /** This Account's own Bills in a Room that are Pending or Rejected, newest first. */
  async myBills(roomId: string): Promise<{ id: number; title: string; description: string | null; amount: number; status: string; reject_note: string | null; shares: { username: string; amount: number }[] }[]> {
    const { rows } = await this.run(
      "select id, title, description, amount, status, reject_note, shares from public.my_bills($1)",
      [roomId],
    );
    return rows.map((r) => ({ ...r, id: Number(r.id) }));
  }

  /** This Account's own Shares in a Room, newest first. */
  async myShares(roomId: string): Promise<{ payer_username: string; title: string; amount: number; status: string }[]> {
    const { rows } = await this.run("select payer_username, title, amount, status from public.my_shares($1)", [roomId]);
    return rows;
  }

  /** Read a Room's Audit log as this Account, newest first. */
  async auditLog(roomId: string): Promise<{ actor_username: string; event_type: string; target_username: string | null; bill_title: string | null; created_at: Date }[]> {
    const { rows } = await this.run(
      "select actor_username, event_type, target_username, bill_title, created_at from public.room_audit_log($1)",
      [roomId],
    );
    return rows;
  }
}

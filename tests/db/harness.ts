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

  /** Void a Bill as this Account (the Payer, the Creator or a Moderator). */
  async voidBill(billId: number) {
    return this.run("select public.void_bill($1)", [billId]);
  }

  /** The live Bills in a Room that this Account may void, newest first. */
  async voidableBills(roomId: string): Promise<{ id: number; payer_username: string; title: string; amount: number }[]> {
    const { rows } = await this.run("select id, payer_username, title, amount from public.voidable_bills($1)", [roomId]);
    return rows.map((r) => ({ ...r, id: Number(r.id) }));
  }

  /** This Account's own Shares in a Room, newest first. */
  async myShares(roomId: string): Promise<{ id: number; payer_username: string; title: string; amount: number; status: string; rejected: boolean }[]> {
    const { rows } = await this.run("select id, payer_username, title, amount, status, rejected from public.my_shares($1)", [roomId]);
    return rows.map((r) => ({ ...r, id: Number(r.id) }));
  }

  /** Mark one of this Account's Shares as paid (the debtor says they paid outside the app). */
  async markPaid(shareId: number) {
    return this.run("select public.mark_share_paid($1)", [shareId]);
  }

  /** Confirm receipt of a Marked-paid Share as its Payer. */
  async confirmPaid(shareId: number) {
    return this.run("select public.confirm_share_paid($1)", [shareId]);
  }

  /** Reject a Marked-paid claim as its Payer, returning the Share to Unpaid. */
  async rejectPaid(shareId: number) {
    return this.run("select public.reject_share_paid($1)", [shareId]);
  }

  /** Marked-paid Shares awaiting this Account's confirmation as Payer. */
  async awaitingConfirmation(roomId: string): Promise<{ id: number; debtor_username: string; title: string; amount: number }[]> {
    const { rows } = await this.run("select id, debtor_username, title, amount from public.awaiting_confirmation($1)", [roomId]);
    return rows.map((r) => ({ ...r, id: Number(r.id) }));
  }

  /** Settled Shares this Account paid or was paid. */
  async settledShares(roomId: string): Promise<{ id: number; payer_username: string; debtor_username: string; title: string; amount: number }[]> {
    const { rows } = await this.run("select id, payer_username, debtor_username, title, amount from public.settled_shares($1)", [roomId]);
    return rows.map((r) => ({ ...r, id: Number(r.id) }));
  }

  /** This Account's net balance with each other Member of a Room (live, unsettled Shares only). */
  async roomBalances(roomId: string): Promise<{ username: string; owed_to_me: number; i_owe: number; net: number }[]> {
    const { rows } = await this.run("select username, owed_to_me, i_owe, net from public.room_balances($1)", [roomId]);
    return rows;
  }

  /** One row per Room this Account is currently in: its net and Needs-your-action count. */
  async roomOverview(): Promise<{ room_id: string; net: number; action_count: number }[]> {
    const { rows } = await this.run("select room_id, net, action_count from public.room_overview() order by room_id");
    return rows;
  }

  /** Voided Bills this Account posted or had a Share on, newest first. */
  async voidedBills(roomId: string): Promise<{ id: number; payer_username: string; title: string; amount: number }[]> {
    const { rows } = await this.run("select id, payer_username, title, amount from public.voided_bills($1)", [roomId]);
    return rows.map((r) => ({ ...r, id: Number(r.id) }));
  }

  /** Read a Room's Audit log as this Account, newest first. */
  async auditLog(roomId: string): Promise<{ actor_username: string; event_type: string; target_username: string | null; bill_title: string | null; created_at: Date }[]> {
    const { rows } = await this.run(
      "select actor_username, event_type, target_username, bill_title, created_at from public.room_audit_log($1)",
      [roomId],
    );
    return rows;
  }

  /** Every Bill in a Room, as this Account sees it (Members only). */
  async roomBills(roomId: string): Promise<RoomBill[]> {
    const { rows } = await this.run(
      `select id, title, amount, payer_username, created_at, voided, share_count, settled_count, status,
              i_am_payer, owed_to_me, i_owe, my_share_settled
         from public.room_bills($1)`,
      [roomId],
    );
    return rows.map((r) => ({ ...r, id: Number(r.id), share_count: Number(r.share_count), settled_count: Number(r.settled_count) }));
  }

  /** One Bill with a line per Share (Members of its Room only). */
  async billDetail(billId: number): Promise<BillDetailLine[]> {
    const { rows } = await this.run(
      `select bill_id, title, description, amount, payer_username, created_at, status, voided,
              share_id, debtor_username, share_amount, share_status, rejected
         from public.bill_detail($1)`,
      [billId],
    );
    return rows.map((r) => ({ ...r, bill_id: Number(r.bill_id), share_id: Number(r.share_id) }));
  }

  /** The event history of one Bill, newest first. */
  async billEvents(billId: number): Promise<{ event_type: string; actor_username: string; target_username: string | null; created_at: Date }[]> {
    const { rows } = await this.run("select event_type, actor_username, target_username, created_at from public.bill_events($1)", [billId]);
    return rows;
  }

  /** Record the Room this Account just opened. */
  async setLastRoom(roomId: string) {
    return this.run("select public.set_last_room($1)", [roomId]);
  }

  /** The Room to reopen after login, or null. */
  async lastRoom(): Promise<string | null> {
    const { rows } = await this.run("select public.last_room() as room_id");
    return rows[0].room_id;
  }
}

export type RoomBill = {
  id: number;
  title: string;
  amount: number;
  payer_username: string;
  created_at: Date;
  voided: boolean;
  share_count: number;
  settled_count: number;
  status: "open" | "awaiting_confirmation" | "settled" | "voided";
  i_am_payer: boolean;
  owed_to_me: number;
  i_owe: number;
  my_share_settled: boolean | null;
};

export type BillDetailLine = {
  bill_id: number;
  title: string;
  description: string | null;
  amount: number;
  payer_username: string;
  created_at: Date;
  status: string;
  voided: boolean;
  share_id: number;
  debtor_username: string;
  share_amount: number;
  share_status: string;
  rejected: boolean;
};

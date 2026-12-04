import { randomUUID } from "node:crypto";
import { expect, type Browser, type Page } from "@playwright/test";
import { auth, codeSentTo, newEmail, PASSWORD, SIGNUP_SUBJECT } from "../db/auth-api";

const API = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON =
  process.env.SUPABASE_ANON_KEY ??
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";

export { PASSWORD };

/** A random Username that is valid (lowercase letters and digits) and will not collide with another run. */
export const newUsername = (tag: string) => `${tag}${randomUUID().replace(/-/g, "").slice(0, 10)}`;

/** Call a database function as the signed-in Account behind `token`. */
async function rpc<T>(token: string, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${API}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: ANON, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`${fn} failed: ${body}`);
  return (body ? JSON.parse(body) : null) as T;
}

export type TestAccount = { email: string; username: string; token: string };

/** A verified Account with a Username, set up through the Auth and database APIs (not the browser). */
export async function createAccount(tag: string): Promise<TestAccount> {
  const email = newEmail(tag);
  const username = newUsername(tag);
  await auth("signup", { email, password: PASSWORD });
  const code = await codeSentTo(email, SIGNUP_SUBJECT);
  const verified = await auth("verify", { type: "signup", email, token: code });
  const { access_token: token } = (await verified.json()) as { access_token: string };
  await rpc(token, "set_username", { p_username: username });
  return { email, username, token };
}

/** The debtor tells the app they paid: marks their first Unpaid Share in the Room as paid (through the API). */
export async function markMyShareSent(debtor: TestAccount, roomId: string) {
  const shares = await rpc<{ id: number; status: string }[]>(debtor.token, "my_shares", { p_room_id: roomId });
  const unpaid = shares.find((s) => s.status === "unpaid");
  if (!unpaid) throw new Error("no unpaid Share to mark");
  await rpc(debtor.token, "mark_share_paid", { p_share_id: unpaid.id });
}

/** Post a Bill as `payer` through the API: `debtor` owes the whole `amount` (the Payer keeps nothing). */
export async function postBillOwedBy(payer: TestAccount, roomId: string, debtor: TestAccount, title: string, amount: number) {
  await rpc(payer.token, "post_bill", {
    p_room_id: roomId,
    p_title: title,
    p_description: null,
    p_amount: amount,
    p_shares: [{ username: debtor.username, amount }],
  });
}

/** Create a Room as `owner` and make it their last-opened Room; returns its Room ID. */
export async function createRoom(owner: TestAccount): Promise<string> {
  const id = await rpc<string>(owner.token, "create_room");
  await rpc(owner.token, "set_last_room", { p_room_id: id });
  return id;
}

export async function joinRoom(member: TestAccount, roomId: string) {
  await rpc(member.token, "join_room", { p_room_id: roomId });
  await rpc(member.token, "set_last_room", { p_room_id: roomId });
}

/** Log in through the login screen. */
export async function logIn(page: Page, account: TestAccount) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
}

/** A second browser session (its own storage), for the other Member. */
export async function otherSession(browser: Browser, like: Page): Promise<Page> {
  const context = await browser.newContext({ viewport: like.viewportSize() ?? undefined });
  return context.newPage();
}

/**
 * The two things every screen must get right on a phone: nothing scrolls sideways at 360px, and every
 * control is at least 44px tall and wide (a checkbox counts through its label).
 */
export async function expectComfortable(page: Page) {
  const original = page.viewportSize();
  await page.setViewportSize({ width: 360, height: original?.height ?? 800 });
  // Check every element, not just the page's scroll width: a page can clip its overflow and still be broken.
  const overflowing = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > vw + 0.5 || r.left < -0.5)) out.push(`${el.tagName.toLowerCase()}.${el.className} ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    return out.slice(0, 8);
  });
  expect(overflowing, "elements outside the 360px screen").toEqual([]);
  if (original) await page.setViewportSize(original);

  const small = await page.evaluate(() => {
    const out: string[] = [];
    const controls = document.querySelectorAll<HTMLElement>("button, a[href], input:not([type=hidden]), textarea");
    for (const el of controls) {
      const target = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? el.labels?.[0] ?? el : el;
      const r = target.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === "hidden") continue;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small, "controls smaller than 44px").toEqual([]);
}

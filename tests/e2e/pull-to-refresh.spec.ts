import { expect, test, type Locator } from "@playwright/test";
import { createAccount, createRoom, joinRoom, logIn, postBillOwedBy } from "./support";

/** A downward swipe of 200px that starts on `target`, as a finger would make it. */
async function pullDown(target: Locator) {
  await target.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const touch = (y: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
    const start = touch(rect.top + 10);
    const end = touch(rect.top + 210);
    const init = { bubbles: true, cancelable: true, composed: true };
    el.dispatchEvent(new TouchEvent("touchstart", { ...init, touches: [start], targetTouches: [start], changedTouches: [start] }));
    el.dispatchEvent(new TouchEvent("touchend", { ...init, touches: [], targetTouches: [], changedTouches: [end] }));
  });
}

test("pulling down refreshes Home on a phone, but not from inside the Bill screen", async ({ page }) => {
  const [payer, debtor] = await Promise.all([createAccount("e2e-pr-p"), createAccount("e2e-pr-d")]);
  const roomId = await createRoom(payer);
  await joinRoom(debtor, roomId);
  await postBillOwedBy(payer, roomId, debtor, "Pulled", 100);

  let feedLoads = 0;
  page.on("request", (r) => { if (r.url().includes("/rpc/room_bills")) feedLoads++; });

  await logIn(page, payer);
  const row = page.getByRole("button", { name: /^Pulled/ });
  await expect(row).toBeVisible();
  const settled = async () => { await page.waitForTimeout(1200); return feedLoads; };
  const before = await settled();

  // On a phone the Home panes are ordinary page content, so a pull that starts on a Bill row refreshes.
  await pullDown(row);
  await expect.poll(() => feedLoads).toBeGreaterThan(before);

  // The Bill screen scrolls inside itself, so a swipe there is just scrolling.
  await row.click();
  const detail = page.getByRole("dialog", { name: "Bill" });
  await expect(detail.getByRole("heading", { name: "Audit log" })).toBeVisible();
  const open = await settled();
  await pullDown(detail.getByRole("heading", { name: "Audit log" }));
  expect(await settled()).toBe(open);
});

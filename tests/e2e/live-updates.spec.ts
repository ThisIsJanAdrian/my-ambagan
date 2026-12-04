import { expect, test } from "@playwright/test";
import { createAccount, createRoom, joinRoom, logIn, postBillOwedBy } from "./support";

test("another Member's new Bill shows up on my open Home without any gesture", async ({ page }) => {
  const [payer, debtor] = await Promise.all([createAccount("e2e-live-payer"), createAccount("e2e-live-debtor")]);
  const roomId = await createRoom(payer);
  await joinRoom(debtor, roomId);

  await logIn(page, debtor);
  await expect(page.getByRole("button", { name: /^Lunch/ })).toHaveCount(0);

  await postBillOwedBy(payer, roomId, debtor, "Lunch", 100);
  await expect(page.getByRole("button", { name: /^Lunch/ })).toBeVisible({ timeout: 10_000 });
});

test("with the subscription down, returning to the tab after 30 seconds still refreshes", async ({ page }) => {
  const [payer, debtor] = await Promise.all([createAccount("e2e-fb-payer"), createAccount("e2e-fb-debtor")]);
  const roomId = await createRoom(payer);
  await joinRoom(debtor, roomId);

  await page.routeWebSocket(/realtime/, (ws) => ws.close());
  await page.clock.install();
  await logIn(page, debtor);

  await postBillOwedBy(payer, roomId, debtor, "Dinner", 100);
  await page.clock.runFor(1_000);
  await expect(page.getByRole("button", { name: /^Dinner/ })).toHaveCount(0); // nothing live

  await page.clock.runFor(31_000);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("button", { name: /^Dinner/ })).toBeVisible();
});

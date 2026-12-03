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

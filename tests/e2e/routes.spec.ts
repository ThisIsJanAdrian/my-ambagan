import { expect, test } from "@playwright/test";
import { createAccount, createRoom, joinRoom, logIn, postBillOwedBy } from "./support";

test("a logged-out visitor to any screen is sent to /login", async ({ page }) => {
  await page.goto("/room");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
});

test("tabs and Bills have their own URLs: Back works and a reload keeps the screen", async ({ page }) => {
  const [payer, debtor] = await Promise.all([createAccount("e2e-rt-p"), createAccount("e2e-rt-d")]);
  const roomId = await createRoom(payer);
  await joinRoom(debtor, roomId);
  await postBillOwedBy(payer, roomId, debtor, "Routed", 100);

  await logIn(page, payer);
  await expect(page).toHaveURL(/\/home$/);

  await page.getByRole("link", { name: "Room", exact: true }).click();
  await expect(page).toHaveURL(/\/room$/);
  await page.reload();
  await expect(page).toHaveURL(/\/room$/);
  await expect(page.getByRole("heading", { name: "Danger zone" })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/home$/);

  await page.getByRole("button", { name: /^Routed/ }).click();
  await expect(page).toHaveURL(/\/home\/bills\/\d+$/);
  await expect(page.getByRole("dialog", { name: "Bill" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("dialog", { name: "Bill" })).toBeVisible();

  await page.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole("dialog", { name: "Bill" })).toHaveCount(0);
});

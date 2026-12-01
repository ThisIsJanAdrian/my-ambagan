import { expect, test } from "@playwright/test";
import { createAccount, createRoom, expectComfortable, joinRoom, logIn } from "./support";

test("the Payer settles a debtor's Share from the Bill screen, and the Bill can then no longer be voided", async ({ page }) => {
  const [payer, debtor] = await Promise.all([createAccount("e2e-sp"), createAccount("e2e-sd")]);
  const roomId = await createRoom(payer);
  await joinRoom(debtor, roomId);

  await logIn(page, payer);
  await page.getByRole("button", { name: "Post a Bill" }).click();
  await page.getByLabel("Title").fill("Groceries");
  await page.getByLabel("Total").fill("200");
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await page.getByRole("button", { name: /Groceries/ }).click();

  const detail = page.getByRole("dialog", { name: "Bill" });
  await expect(detail.getByRole("button", { name: "Void this Bill" })).toBeVisible();
  await expectComfortable(page);

  // Settling asks first, spelling out the consequence.
  await detail.getByRole("button", { name: `Mark ${debtor.username}'s Share settled` }).click();
  const sheet = page.getByRole("dialog", { name: new RegExp(`Mark ${debtor.username}'s Share settled`) });
  await expect(sheet).toContainText("cannot be undone");
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(detail.getByText("Unpaid")).toBeVisible();

  await detail.getByRole("button", { name: `Mark ${debtor.username}'s Share settled` }).click();
  await sheet.getByRole("button", { name: "Mark settled" }).click();
  await expect(page.getByRole("status").filter({ hasText: "marked settled" })).toBeVisible();

  await expect(detail.getByText("Settled", { exact: true }).first()).toBeVisible();
  await expect(detail.getByRole("button", { name: /Mark .* settled/ })).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "Void this Bill" })).toHaveCount(0);
  await expect(detail).toContainText(`${payer.username} marked ${debtor.username}'s Share settled`);
});

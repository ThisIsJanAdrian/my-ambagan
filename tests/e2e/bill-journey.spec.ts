import { expect, test } from "@playwright/test";
import { createAccount, createRoom, expectComfortable, joinRoom, logIn, otherSession } from "./support";

test("post a Bill with the +, the other Member marks their Share paid, the Payer confirms", async ({ page, browser }) => {
  const [payer, debtor] = await Promise.all([createAccount("e2e-payer"), createAccount("e2e-debtor")]);
  const roomId = await createRoom(payer);
  await joinRoom(debtor, roomId);

  // The Payer posts a Bill with the +.
  await logIn(page, payer);
  await expect(page.getByRole("button", { name: /Switch Room/ })).toContainText(roomId);
  await expectComfortable(page);
  await page.getByRole("button", { name: "Post a Bill" }).click();
  await page.getByLabel("Title").fill("Dinner-at-the-very-long-unbroken-restaurant-name-1234567890");
  await page.getByLabel("Total").fill("200");
  await expect(page.getByText("₱0 remaining")).toBeVisible();
  await expect(page.getByLabel(`Amount for ${debtor.username}`)).toHaveValue("100");
  await expectComfortable(page);
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Bill posted" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Dinner/ })).toContainText("Open");
  await expect(page.getByRole("button", { name: /Dinner/ })).toContainText("+₱100");

  // The other Member marks their Share paid.
  const second = await otherSession(browser, page);
  await logIn(second, debtor);
  await expect(second.getByRole("heading", { name: /Needs your action \(1\)/ })).toBeVisible();
  await expectComfortable(second);
  await second.getByRole("button", { name: /Mark paid/ }).click();
  await expect(second.getByRole("status").filter({ hasText: "Marked paid" })).toBeVisible();
  await expect(second.getByRole("heading", { name: /Needs your action/ })).toHaveCount(0);
  await expect(second.getByRole("button", { name: /Dinner/ })).toContainText("Awaiting confirmation");

  // The Payer confirms receipt; the Bill settles.
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("heading", { name: /Needs your action \(1\)/ })).toBeVisible();
  await page.getByRole("button", { name: /Confirm/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Payment confirmed" })).toBeVisible();
  await page.getByRole("button", { name: "Settled", exact: true }).click();
  await expect(page.getByRole("button", { name: /Dinner/ })).toContainText("Settled");
  await expectComfortable(page);
});

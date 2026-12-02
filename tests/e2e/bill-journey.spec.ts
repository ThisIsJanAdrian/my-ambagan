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
  await expect(page.getByRole("button", { name: /^Dinner/ })).toContainText("Open");
  await expect(page.getByRole("button", { name: /^Dinner/ })).toContainText("+₱100");

  // The summary reads "You're owed", "You owe" and a plain signed Net; the per-person details start hidden on both layouts.
  const summary = page.getByRole("region", { name: "Summary" });
  await expect(summary).toContainText("You’re owed");
  await expect(summary).toContainText("You owe");
  await expect(summary).toContainText("Net");
  await expect(summary).toContainText("+₱100");
  await expect(summary.getByText("before netting")).toHaveCount(0);
  await summary.getByRole("button", { name: "Show details" }).click();
  await expect(summary.getByText("before netting")).toBeVisible();
  await summary.getByRole("button", { name: "Hide details" }).click();
  await expect(summary.getByText("before netting")).toHaveCount(0);

  // Opening the Bill shows its audit log in the content area and leaves the nav in view (side on desktop, bottom on phone).
  await page.getByRole("button", { name: /^Dinner/ }).click();
  const detail = page.getByRole("dialog", { name: "Bill" });
  await expect(detail.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await expect(detail).toContainText(`${payer.username} posted this Bill`);
  const [d, nav] = [await detail.boundingBox(), await page.getByRole("navigation", { name: "Main" }).boundingBox()];
  const overlap = d!.x < nav!.x + nav!.width && d!.x + d!.width > nav!.x && d!.y < nav!.y + nav!.height && d!.y + d!.height > nav!.y;
  expect(overlap, "Bill detail must not cover the nav").toBe(false);
  // The Bill header runs the whole width of the content area: its Back button sits at the left edge, not in a centred column.
  const back = await detail.getByRole("button", { name: "Back" }).boundingBox();
  expect(back!.x - d!.x, "header starts at the left edge").toBeLessThan(24);
  await expectComfortable(page);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(detail).toHaveCount(0);

  // The other Member marks their Share paid.
  const second = await otherSession(browser, page);
  await logIn(second, debtor);
  await expect(second.getByRole("heading", { name: /Needs your action \(1\)/ })).toBeVisible();
  await expectComfortable(second);
  await second.getByRole("button", { name: /Mark paid/ }).click();
  await expect(second.getByRole("status").filter({ hasText: "Marked paid" })).toBeVisible();
  await expect(second.getByRole("heading", { name: /Needs your action \(/ })).toHaveCount(0); // desktop keeps the heading, without a count
  await expect(second.getByRole("button", { name: /^Dinner/ })).toContainText("Awaiting confirmation");

  // The Payer confirms receipt; the Bill settles.
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("heading", { name: /Needs your action \(1\)/ })).toBeVisible();
  await page.getByRole("button", { name: /Confirm/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Payment confirmed" })).toBeVisible();
  await page.getByRole("button", { name: "Settled", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Dinner/ })).toContainText("Settled");
  await expectComfortable(page);
});

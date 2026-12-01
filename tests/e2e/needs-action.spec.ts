import { expect, test } from "@playwright/test";
import { createAccount, createRoom, expectComfortable, joinRoom, logIn, otherSession, postBillOwedBy } from "./support";

// Phone: the card is hidden when empty and lists everything. Desktop: a placeholder when empty, three rows, and See all.
test("Needs your action adapts to the layout: placeholder, a short list, and See all", async ({ page, browser }) => {
  const [payer, debtor] = await Promise.all([createAccount("e2e-na-p"), createAccount("e2e-na-d")]);
  const roomId = await createRoom(payer);
  await joinRoom(debtor, roomId);
  for (const n of [1, 2, 3, 4]) await postBillOwedBy(payer, roomId, debtor, `Errand ${n}`, 100);
  const wide = (page.viewportSize()?.width ?? 0) >= 768;

  // The Payer has nothing to act on.
  await logIn(page, payer);
  await expect(page.getByRole("region", { name: "Summary" })).toBeVisible();
  if (wide) await expect(page.getByText("Nothing needs your action right now.")).toBeVisible();
  else await expect(page.getByRole("heading", { name: /Needs your action/ })).toHaveCount(0);

  // The debtor owes on four Bills.
  const second = await otherSession(browser, page);
  await logIn(second, debtor);
  await expect(second.getByRole("heading", { name: "Needs your action (4)" })).toBeVisible();
  const markButtons = second.getByRole("button", { name: /^Mark paid/ });
  await expect(second.getByRole("region", { name: "Summary" })).toContainText("−₱400");

  if (!wide) {
    await expect(markButtons).toHaveCount(4);
    await expect(second.getByRole("button", { name: /See all/ })).toHaveCount(0);
    await expectComfortable(second);
    return;
  }

  await expect(markButtons).toHaveCount(3);
  await second.getByRole("button", { name: "See all (4)" }).click();
  const all = second.getByRole("dialog", { name: "Needs your action" });
  await expect(all.getByRole("button", { name: /^Mark paid/ })).toHaveCount(4);
  const [d, nav] = [await all.boundingBox(), await second.getByRole("navigation", { name: "Main" }).boundingBox()];
  expect(d!.x, "the full list opens beside the sidebar, not over it").toBeGreaterThanOrEqual(nav!.x + nav!.width);
  await all.getByRole("button", { name: /^Mark paid/ }).first().click();
  await expect(second.getByRole("status").filter({ hasText: "Marked paid" })).toBeVisible();
  await expect(all.getByRole("button", { name: /^Mark paid/ })).toHaveCount(3);
  await all.getByRole("button", { name: "Back" }).click();
  await expect(second.getByRole("heading", { name: "Needs your action (3)" })).toBeVisible();
  await expect(second.getByRole("button", { name: /See all/ })).toHaveCount(0);
});

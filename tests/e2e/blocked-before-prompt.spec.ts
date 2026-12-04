import { expect, test } from "@playwright/test";
import { createAccount, createRoom, joinRoom, logIn, otherSession } from "./support";

// Rules that block an action are explained up front: nobody types BYE just to be told no.
test("Leave and Kick blocked by unsettled Shares show a fixed message before any confirmation", async ({ page, browser }) => {
  const [creator, debtor, spare] = await Promise.all([createAccount("e2e-ctr"), createAccount("e2e-dbt"), createAccount("e2e-spr")]);
  const roomId = await createRoom(creator);
  await joinRoom(debtor, roomId);
  await joinRoom(spare, roomId);

  // The Creator posts a Bill the debtor still owes on.
  await logIn(page, creator);
  await page.getByRole("button", { name: "Post a Bill" }).click();
  await page.getByLabel("Title").fill("Lunch");
  await page.getByLabel("Total").fill("300");
  await page.getByLabel(`Include ${spare.username}`).uncheck();
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Lunch/ })).toBeVisible();

  // The debtor cannot leave: the message appears, and no prompt asking for BYE does.
  const second = await otherSession(browser, page);
  await logIn(second, debtor);
  await second.getByRole("button", { name: "Room", exact: true }).click();
  await second.getByRole("button", { name: "Leave Room" }).click();
  await expect(second.getByRole("alert").filter({ hasText: "You can’t leave yet because you currently have unsettled Shares." })).toBeVisible();
  await expect(second.getByRole("dialog")).toHaveCount(0);
  // The message floats at the bottom left, above the bottom bar, not at the top of the screen.
  const banner = await second.getByRole("alert").filter({ hasText: "You can’t leave yet" }).boundingBox();
  const phoneBar = await second.getByRole("navigation", { name: "Main" }).boundingBox();
  expect(banner!.y, "banner is in the lower half").toBeGreaterThan(second.viewportSize()!.height / 2);
  expect(banner!.y + banner!.height, "banner sits above the bottom bar").toBeLessThanOrEqual(phoneBar!.y);

  // The Creator cannot kick the debtor either.
  await page.getByRole("button", { name: "Room", exact: true }).click();
  await page.getByRole("button", { name: `Actions for ${debtor.username}` }).click();
  await page.getByRole("menuitem", { name: `Kick ${debtor.username}` }).click();
  await expect(page.getByRole("alert").filter({ hasText: `You can’t remove ${debtor.username} yet because they have unsettled Shares.` })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Dismiss" }).click();

  // A Member with no Shares can be kicked: the prompt opens, needs BYE, and the toast sits bottom left above the bar.
  await page.getByRole("button", { name: `Actions for ${spare.username}` }).click();
  await page.getByRole("menuitem", { name: `Kick ${spare.username}` }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const kick = dialog.getByRole("button", { name: "Kick", exact: true });
  await expect(kick).toBeDisabled();
  await dialog.getByLabel("Type BYE to confirm").fill("bye");
  await expect(kick).toBeDisabled(); // matched exactly by case
  await dialog.getByLabel("Type BYE to confirm").fill("BYE");
  await kick.click();

  const toast = page.getByRole("status").filter({ hasText: `${spare.username} was removed` });
  await expect(toast).toBeVisible();
  const [t, bar, vp] = [await toast.boundingBox(), await page.getByRole("navigation", { name: "Main" }).boundingBox(), page.viewportSize()!];
  expect(t!.x + t!.width / 2, "toast sits in the left half").toBeLessThan(vp.width / 2);
  expect(t!.y + t!.height, "toast sits above the bottom bar").toBeLessThanOrEqual(bar!.y);
});

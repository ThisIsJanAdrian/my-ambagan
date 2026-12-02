import { expect, test } from "@playwright/test";
import { createAccount, createRoom, expectComfortable, joinRoom, logIn, otherSession } from "./support";

test("the Room tab: rename, Room ID chip, and a Member's own log", async ({ page, browser }) => {
  const [creator, member] = await Promise.all([createAccount("e2e-rt-a"), createAccount("e2e-rt-b")]);
  const roomId = await createRoom(creator);
  await joinRoom(member, roomId);

  await logIn(page, creator);
  await page.getByRole("button", { name: "Room", exact: true }).click();

  // The default name is the Room ID; no separate Room settings card.
  await expect(page.getByRole("heading", { name: roomId })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy Room ID" }).filter({ hasText: roomId })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Room settings" })).toHaveCount(0);

  // Copying the Room ID confirms with a toast, not by changing the chip.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy Room ID" }).filter({ hasText: roomId }).click();
  await expect(page.getByRole("status").filter({ hasText: "Room ID copied" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy Room ID" }).filter({ hasText: roomId })).toBeVisible();
  await expect(page.getByRole("button", { name: "Lock Room" })).toBeDisabled();
  await expectComfortable(page);

  // The Creator renames it; the title bar picks the name up. Nobody else gets the edit icon.
  await page.getByRole("button", { name: "Rename Room" }).click();
  await page.getByLabel("Room name").fill("Boracay trip");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Boracay trip" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Switch Room/ })).toContainText("Boracay trip");

  const second = await otherSession(browser, page);
  await logIn(second, member);
  await second.getByRole("button", { name: "Room", exact: true }).click();
  await expect(second.getByRole("heading", { name: "Boracay trip" })).toBeVisible();
  await expect(second.getByRole("button", { name: "Rename Room" })).toHaveCount(0);

  // Clicking a Member (yourself included) reveals the log filtered to them.
  await page.getByRole("button", { name: new RegExp(member.username) }).first().click();
  const region = page.getByRole("region", { name: `Audit log for ${member.username}` });
  await expect(region).toContainText(`${member.username} joined`);
  await expect(region).not.toContainText("renamed the Room");
  await page.getByRole("button", { name: new RegExp(creator.username) }).first().click();
  await expect(page.getByRole("region", { name: `Audit log for ${creator.username}` })).toContainText("renamed the Room");
  await expectComfortable(page);
});

import { expect, test } from "@playwright/test";
import { createAccount, expectComfortable, logIn, otherSession } from "./support";

test("one Account creates a Room and a second Account joins it with the Room ID", async ({ page, browser }) => {
  const [creator, joiner] = await Promise.all([createAccount("e2e-owner"), createAccount("e2e-joiner")]);

  await logIn(page, creator);
  await expect(page.getByRole("heading", { name: "No Room" })).toBeVisible();
  await page.getByRole("button", { name: "Create a Room" }).click();

  const titleBar = page.getByRole("button", { name: /Switch Room/ });
  await expect(titleBar).toBeVisible();
  const roomId = (await titleBar.innerText()).trim();
  expect(roomId).toMatch(/^[a-z]{5}(-[a-z]{5}){3}$/);
  await expect(page.getByRole("status").filter({ hasText: "Room created" })).toBeVisible();
  await expectComfortable(page);

  await page.getByRole("button", { name: "Room", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Room #\d+/ })).toBeVisible();
  await expect(page.getByText(creator.username)).toBeVisible();
  await expect(page.getByText("Creator", { exact: true })).toBeVisible();
  await expectComfortable(page);

  const second = await otherSession(browser, page);
  await logIn(second, joiner);
  await expect(second.getByRole("heading", { name: "No Room" })).toBeVisible();
  await second.getByRole("button", { name: "Join with Room ID" }).click();
  await second.getByLabel("Room ID", { exact: true }).fill(roomId);
  await expectComfortable(second);
  await second.getByRole("button", { name: "Join", exact: true }).click();

  await expect(second.getByRole("button", { name: /Switch Room/ })).toContainText(roomId);
  await second.getByRole("button", { name: "Room", exact: true }).click();
  await expect(second.getByText(joiner.username)).toBeVisible();
  await expect(second.getByText(creator.username)).toBeVisible();
  await expectComfortable(second);
});

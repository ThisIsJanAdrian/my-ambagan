import { expect, test } from "@playwright/test";
import { createAccount, createRoom, joinRoom, logIn } from "./support";

test("a reload returns to the Room last opened through the UI", async ({ page }) => {
  const [a, b] = await Promise.all([createAccount("e2e-last-a"), createAccount("e2e-last-b")]);
  const first = await createRoom(a);
  const second = await createRoom(b);
  await joinRoom(a, second); // a belongs to both; the API leaves `second` as the last-opened Room

  await logIn(page, a);
  const title = page.getByRole("button", { name: /Switch Room/ });
  await expect(title).toContainText(second);

  // Switch to the other Room in the UI, then reload: it must come back to that one, not the older choice.
  await title.click();
  await page.getByRole("button", { name: first }).click();
  await expect(title).toContainText(first);
  await page.reload();
  await expect(title).toContainText(first);
});

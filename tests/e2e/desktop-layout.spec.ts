import { expect, test } from "@playwright/test";
import { createAccount, createRoom, joinRoom, logIn, postBillOwedBy } from "./support";

test("Home stays readable on small and large desktop windows", async ({ page }) => {
  const [ana, ben] = await Promise.all([createAccount("e2e-ana"), createAccount("e2e-ben")]);
  const roomId = await createRoom(ana);
  await joinRoom(ben, roomId);
  await postBillOwedBy(ana, roomId, ben, "Rent", 12345);
  await logIn(page, ana);
  await expect(page.getByRole("button", { name: /^Rent/ })).toBeVisible();

  for (const width of [768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    // A summary amount that wraps is taller than one line of text.
    for (const amount of await page.getByRole("region", { name: "Summary" }).locator(".big").all()) {
      expect((await amount.boundingBox())!.height, `summary amount wraps at ${width}px`).toBeLessThan(45);
    }
    // The Add a bill button must not sit over the Bill feed.
    const fab = (await page.getByRole("button", { name: "Add a bill" }).boundingBox())!;
    const feed = (await page.getByRole("button", { name: /^Rent/ }).boundingBox())!;
    const overlaps = fab.x < feed.x + feed.width && fab.x + fab.width > feed.x && fab.y < feed.y + feed.height && fab.y + fab.height > feed.y;
    expect(overlaps, `+ covers the feed at ${width}px`).toBe(false);
  }
});

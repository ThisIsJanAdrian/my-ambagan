import { expect, test } from "@playwright/test";
import { codeSentTo, newEmail, PASSWORD, SIGNUP_SUBJECT } from "../db/auth-api";
import { createAccount, createRoom, newUsername } from "./support";

test("a logged-out friend opens an Invite link, signs up and lands in the Room", async ({ page }) => {
  const creator = await createAccount("e2e-inviter");
  const roomId = await createRoom(creator);
  const email = newEmail("e2e-invitee");

  await page.goto(`/join/${roomId}`);
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.getByLabel("6-digit code").fill(await codeSentTo(email, SIGNUP_SUBJECT));
  await page.getByRole("button", { name: "Verify" }).click();
  await page.getByLabel("Username").fill(newUsername("invitee"));
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("button", { name: /Switch Room/ })).toContainText(roomId);
  await expect(page.getByRole("status").filter({ hasText: "Joined the Room" })).toBeVisible();
});

test("an old /?join= link still works, and an unknown Room shows the join error with the ID prefilled", async ({ page }) => {
  const account = await createAccount("e2e-lost");
  await page.goto("/?join=zzzzz-zzzzz-zzzzz-zzzzz");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "No Room" })).toBeVisible();
  await expect(page.getByLabel("Room ID", { exact: true })).toHaveValue("zzzzz-zzzzz-zzzzz-zzzzz");
  await expect(page.getByText("No Room has that Room ID.")).toBeVisible();
});

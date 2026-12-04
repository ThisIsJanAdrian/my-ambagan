import { expect, test } from "@playwright/test";
import { codeSentTo, newEmail, PASSWORD, SIGNUP_SUBJECT } from "../db/auth-api";
import { expectComfortable, newUsername } from "./support";

test("sign up, verify the emailed code and choose a Username, ending on the No Room screen", async ({ page }) => {
  const email = newEmail("e2e-signup");
  const username = newUsername("signup");

  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
  await expectComfortable(page);

  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page.getByText("Step 1 of 3")).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Show password" }).click();
  await expectComfortable(page);
  await page.getByRole("button", { name: "Sign up" }).click();

  await expect(page.getByText("Step 2 of 3")).toBeVisible();
  await page.getByLabel("6-digit code").fill(await codeSentTo(email, SIGNUP_SUBJECT));
  await expectComfortable(page);
  await page.getByRole("button", { name: "Verify" }).click();

  await expect(page.getByText("Step 3 of 3")).toBeVisible();
  await page.getByLabel("Username").fill(username);
  await expect(page.getByText(`“${username}” is available.`)).toBeVisible();
  await expectComfortable(page);
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "No Room" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create a room" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Join with room ID" })).toBeVisible();
  await expectComfortable(page);
});

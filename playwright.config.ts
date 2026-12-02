import { defineConfig } from "@playwright/test";

const PORT = 3000;

// Browser smoke tests: they show the UI is wired to the database API. Rules are tested at the database seam.
// They need the local Supabase stack running (`npm run db:start`) and use their own randomly named Accounts.
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, browserName: "chromium", trace: "retain-on-failure" },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 } } },
    // The floating + only exists from 48rem up, so the post, mark and confirm journey runs once on a laptop too.
    { name: "desktop", testMatch: ["**/bill-journey.spec.ts", "**/needs-action.spec.ts", "**/desktop-layout.spec.ts"], use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});

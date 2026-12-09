// End-to-end tests against the production build with a mocked backend: `npm run e2e`.
// Supabase and /api/* are stubbed in e2e/fixtures.ts, so no keys or network are needed.
import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;
// a preinstalled Chromium (cloud containers) can be used instead of `npx playwright install chromium`
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "e2e",
  outputDir: ".tmp/e2e-results",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { outputFolder: ".tmp/e2e-report", open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: { executablePath },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
    // a narrow phone (iPhone SE width) on Chromium, so CI needs a single browser
    { name: "small-phone", use: { ...devices["Pixel 7"], viewport: { width: 375, height: 667 } } },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});

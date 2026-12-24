import { defineConfig, devices } from "@playwright/test";

const state = "--config tests/e2e/wrangler.jsonc --persist-to .wrangler/e2e";
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:8788",
    trace: "retain-on-failure",
    // Set CHROMIUM_PATH to use a browser that is already installed.
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 850 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `wrangler d1 migrations apply DB --local ${state} && wrangler dev --port 8788 ${state}`,
    url: "http://localhost:8788/api/health",
    timeout: 60_000,
    reuseExistingServer: !process.env.CI,
  },
});

import { defineConfig, devices } from "@playwright/test";

// These tests open the real app in a real Chrome browser.
// The app starts automatically before the tests run (see "webServer").
// No backend or database is needed: the tests only check what a visitor
// can do before signing in.
export default defineConfig({
  testDir: "./tests",
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:3000",
    screenshot: "only-on-failure",
    // Set SLOWMO=500 to watch the browser click through the app.
    launchOptions: { slowMo: Number(process.env.SLOWMO ?? 0) }
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev --workspace=frontend",
    cwd: "..",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120_000,
    env: {
      // Placeholder values so the app can start without a real Supabase project.
      NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "e2e-placeholder-key"
    }
  }
});

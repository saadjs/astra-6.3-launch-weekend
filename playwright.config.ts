import { defineConfig, devices } from "@playwright/test"
import { mkdirSync } from "node:fs"
import { resolve } from "node:path"

// macOS Firefox needs a profile directory even when Playwright supplies a temporary one.
function firefoxOptions() {
  if (process.platform !== "darwin") return {}
  const home = resolve("node_modules/.cache/playwright/firefox-home")
  for (const folder of ["Application Support", "Caches"]) {
    mkdirSync(resolve(home, "Library", folder, "Firefox", "Profiles"), {
      recursive: true,
    })
  }
  return { env: { ...process.env, HOME: home, CFFIXED_USER_HOME: home } }
}

const port = Number(process.env.PLAYWRIGHT_PORT ?? 43219)
const baseURL = "http://127.0.0.1:" + port
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  timeout: 30_000,
  expect: { timeout: 5_000 },
  workers: 3,
  use: { baseURL, reducedMotion: "reduce", trace: "retain-on-failure" },
  webServer: {
    command:
      "npm run preview -- --host 127.0.0.1 --port " + port + " --strictPort",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 45_000,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"], launchOptions: firefoxOptions() },
    },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "phone", use: { ...devices["iPhone 15"] } },
  ],
})

import { defineConfig, devices } from "@playwright/test";

// Serves the app with `next dev`; the viewer is a static file under public/.
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3100", ...devices["Desktop Chrome"], viewport: { width: 1366, height: 860 } },
  webServer: { command: "npx next dev -p 3100", url: "http://localhost:3100/viewer/coach.html", reuseExistingServer: true, timeout: 180_000 },
});

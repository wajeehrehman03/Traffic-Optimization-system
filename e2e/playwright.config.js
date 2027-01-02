// Cross-browser smoke suite C1-C25 (TID29 / NFR-05, KAN-87): Chrome and Edge (installed, branded builds with
// H.264 for the demo videos) and Firefox (Playwright build) at
// 1366x768 and 1920x1080 against BASE_URL (default: the deployed dashboard).
import { defineConfig, devices } from "@playwright/test";

const sizes = { "1366": { width: 1366, height: 768 }, "1920": { width: 1920, height: 1080 } };
const browsers = { chrome: { ...devices["Desktop Chrome"], channel: "chrome" }, firefox: devices["Desktop Firefox"], edge: { ...devices["Desktop Edge"], channel: "msedge" } };

export default defineConfig({
  testDir: ".",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: 1,                       // the checks share one production project; run them one after another
  retries: 1,
  reporter: [["list"], ["json", { outputFile: "results/results.json" }]],
  use: { baseURL: process.env.BASE_URL || "https://main.d2l5uhpki316tz.amplifyapp.com", trace: "retain-on-failure", acceptDownloads: true },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.js/, use: { ...browsers.chrome } },
    ...Object.entries(browsers).flatMap(([b, device]) => Object.entries(sizes).map(([s, viewport]) => ({
      name: `${b}-${s}`, testMatch: /(checks|csp)\.spec\.js/, dependencies: ["setup"], use: { ...device, viewport },
    }))),
  ],
});

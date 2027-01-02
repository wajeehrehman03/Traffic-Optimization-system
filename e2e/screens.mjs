// Screenshots of every dashboard page for UI review (not part of the test suite):
//   BASE_URL=http://localhost:5173 node e2e/screens.mjs [outDir] [path ...]
// Uses the signed-in states written by auth.setup.js; images go to outDir (default e2e/screens, git-ignored).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { authFile } from "./helpers.js";

const BASE = process.env.BASE_URL || "http://localhost:5173";
const out = process.argv[2] || join(import.meta.dirname, "screens");
const only = process.argv.slice(3);
const PAGES = [
  ["ADMIN", "/map", "map"], ["ADMIN", "/", "overview"], ["OPERATOR", "/monitoring", "monitoring"], ["ADMIN", "/alerts", "alerts"], ["ADMIN", "/signals", "signals"], ["ADMIN", "/reports", "reports"],
  ["ADMIN", "/cameras", "cameras"], ["ADMIN", "/green-limits", "green-limits"], ["ADMIN", "/users", "users"],
  ["ADMIN", "/settings", "settings"], ["ADMIN", "/health", "health"], ["REPORTER", "/model", "model"], ["ADMIN", "/intersections/INT-007", "intersection"],
];

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
for (const [role, path, name] of PAGES.filter(([, p, n]) => !only.length || only.includes(n) || only.includes(p))) {
  const ctx = await browser.newContext({ storageState: authFile(role), viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE + path);
  await page.getByRole("banner").waitFor({ timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(3000);
  await page.screenshot({ path: join(out, `${name}.png`), fullPage: true });
  if (name === "alerts") {                      // incident detail panel
    await page.getByLabel("Traffic alerts").getByRole("row").nth(1).click().catch(() => {});
    await page.waitForTimeout(2500);
    await page.screenshot({ path: join(out, "alerts-detail.png"), fullPage: true });
  }
  if (name === "map") {                         // zoomed area with camera, signal and incident layers
    await page.getByLabel("Area").selectOption("Gulberg").catch(() => {});
    await page.getByRole("button", { name: /Liberty Chowk/ }).click().catch(() => {});
    await page.waitForTimeout(4000);
    await page.screenshot({ path: join(out, "map-area.png"), fullPage: true });
  }
  if (name === "monitoring") {                  // also the single-camera view with the AI overlay
    await page.getByRole("button", { name: /^Open CAM-/ }).nth(2).click();
    await page.waitForTimeout(7000);
    await page.screenshot({ path: join(out, "monitoring-single.png"), fullPage: true });
  }
  console.log(`${name}.png`);
  await ctx.close();
}
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const login = await ctx.newPage();
await login.goto(BASE + "/login");
await login.waitForTimeout(1500);
await login.screenshot({ path: join(out, "login.png") });
await browser.close();

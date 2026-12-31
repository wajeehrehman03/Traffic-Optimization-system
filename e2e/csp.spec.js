// KAN-169: collects Content-Security-Policy violations (also reported while the policy is Report-Only) on every
// dashboard page, including a demo video and the map tiles. Zero violations -> the policy can be enforced.
import { expect, test } from "@playwright/test";
import { authFile } from "./helpers.js";

test.use({ storageState: authFile("ADMIN") });

test("no CSP violations on any dashboard page", async ({ page }) => {
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  const violations = new Set();
  for (const path of ["/", "/alerts", "/reports", "/signals", "/cameras", "/users", "/settings", "/green-limits", "/intersections/INT-007"]) {
    await page.goto(path);
    await expect(page.getByRole("link", { name: "City map" })).toBeVisible();
    if (path.startsWith("/intersections")) await page.getByRole("button", { name: /Camera view N/ }).click();
    await page.waitForTimeout(3_000);
    for (const v of await page.evaluate(() => window.__csp)) violations.add(`${path}: ${v}`);
  }
  expect([...violations]).toEqual([]);
});

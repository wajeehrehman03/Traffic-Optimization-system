// Cross-browser checks C1-C25 (spec Table 73). Live checks (C9, C10) expect the demo feeder to run for Gulberg:
//   node apps/api/scripts/demo-feed.js --area Gulberg --minutes 30
// C1-C4 exercise the login form; the other checks reuse one signed-in session per role (auth.setup.js), which keeps
// the number of sign-ins below Firebase's rate limit.
import { expect, test } from "@playwright/test";
import { account, authFile, inject, login } from "./helpers.js";

const section = (page, heading) => page.locator("section", { has: page.getByRole("heading", { name: heading, exact: true }) });
const noHorizontalScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const open = async (page, path = "/") => {
  await page.goto(path);
  await expect(page.getByRole("link", { name: "City map" })).toBeVisible();
};

// Tests run in file order with one worker (C14 -> C15 and C16 -> C17 build on each other); a failure does not
// stop the remaining checks.


test("C1 sign in with valid credentials", async ({ page }) => {
  await login(page, "REPORTER");
  await expect(page.getByRole("banner").getByText("REPORTER", { exact: true })).toBeVisible();   // role badge
});


test("C2 error message for invalid credentials", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(account("REPORTER").email);
  await page.getByLabel("Password").fill("definitely-not-the-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("Invalid credentials");
});


test("C3 sign out returns to the login page", async ({ page }) => {
  await login(page, "OPERATOR");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await page.goto("/alerts");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();      // listeners detached, no access
});


test("C4 session persists after page reload", async ({ page }) => {
  await login(page, "REPORTER");
  await page.reload();
  await expect(page.getByRole("link", { name: "City map" })).toBeVisible();
});


test.describe("REPORTER", () => {
  test.use({ storageState: authFile("REPORTER") });
  test.beforeEach(async ({ page }) => open(page, "/map"));

  test("C5 role-based menu: REPORTER sees no admin pages and no override", async ({ page }) => {
    for (const item of ["Cameras", "Users", "Settings", "Green limits"]) await expect(page.getByRole("link", { name: item })).toHaveCount(0);
    await open(page, "/intersections/INT-007");
    await expect(page.getByRole("heading", { name: /Liberty Chowk/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Manual override" })).toHaveCount(0);
  });


  test("C6 map tiles load", async ({ page }) => {
    await expect.poll(() => page.locator("img.leaflet-tile-loaded").count()).toBeGreaterThan(3);
  });


  test("C7 intersection markers and colour coding", async ({ page }) => {
    await expect.poll(() => page.locator("path.leaflet-interactive").count()).toBeGreaterThanOrEqual(20);
    await expect(page.getByLabel("Legend")).toContainText("Severe");
    await expect(page.getByText(/Intersections \(20\)/)).toBeVisible();
  });


  test("C8 marker / list selection shows intersection details", async ({ page }) => {
    await page.getByRole("button", { name: /Liberty Chowk/ }).click();
    await expect(page.getByLabel("Intersection summary")).toContainText("Liberty Chowk");
    await expect(page.getByRole("link", { name: /Open detail view/ })).toBeVisible();
  });


  test("C9 live density updates through the listener", async ({ page }) => {
    await page.getByLabel("Area").selectOption("Gulberg");
    const live = page.getByRole("button", { name: /Gulberg/ }).filter({ hasNotText: "No recent data" });
    await expect.poll(() => live.count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(3);
  });


  test("C18 hourly chart renders with tooltip", async ({ page }) => {
    await page.getByRole("link", { name: "Reports" }).click();
    const bars = page.getByTestId("bar");
    await expect.poll(() => bars.count()).toBeGreaterThan(24);
    await expect(bars.first().locator("title")).toHaveText(/vehicles, density/);
  });


  test("TID20 hourly report PNG export (HR-01)", async ({ page }) => {
    await page.getByRole("link", { name: "Reports" }).click();
    const hourly = section(page, "Hourly traffic report");
    await expect.poll(() => page.getByTestId("bar").count()).toBeGreaterThan(24);
    const [download] = await Promise.all([page.waitForEvent("download"), hourly.getByRole("button", { name: "Export PNG" }).click()]);
    expect(download.suggestedFilename()).toMatch(/^hourly_INT-\d{3}_7d\.png$/);
    const bytes = await (await import("node:fs/promises")).readFile(await download.path());
    expect(bytes.subarray(1, 4).toString()).toBe("PNG");                       // a real PNG file, not an empty blob
    expect(bytes.length).toBeGreaterThan(5_000);
  });

  test("C19 heat map renders with tooltip", async ({ page }) => {
    await page.getByRole("link", { name: "Reports" }).click();
    const grid = page.getByRole("grid", { name: /Mean vehicles per hour/ });
    await expect(grid.getByRole("gridcell")).toHaveCount(168);
    await grid.getByRole("gridcell", { name: /Mon 09:00/ }).hover();
    await expect(page.getByText(/Mon 09:00/).first()).toBeVisible();
  });


  test("C20 date-range picker filters the anomaly history", async ({ page }) => {
    await page.getByRole("link", { name: "Reports" }).click();
    const hist = section(page, "Anomaly history");
    const to = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
    const from = new Date(Date.now() + 5 * 3_600_000 - 20 * 86_400_000).toISOString().slice(0, 10);
    await hist.getByLabel("From").fill(from);
    await hist.getByLabel("To").fill(to);
    await hist.getByRole("button", { name: "Search" }).click();
    await expect.poll(() => hist.getByRole("row").count()).toBeGreaterThan(1);
  });


  test("C21 CSV download", async ({ page }) => {
    await page.getByRole("link", { name: "Reports" }).click();
    const exp = section(page, "Export report");
    await exp.getByLabel("CSV").check();
    const [download] = await Promise.all([page.waitForEvent("download"), exp.getByRole("button", { name: "Download" }).click()]);
    expect(download.suggestedFilename()).toMatch(/\.csv$/);
  });

});

test.describe("OPERATOR", () => {
  test.use({ storageState: authFile("OPERATOR") });
  test.beforeEach(async ({ page }) => open(page));

  test("C10 signal state indicator and countdown update", async ({ page }) => {
    await page.goto("/intersections/INT-007");
    const remaining = page.getByLabel("Remaining", { exact: true });          // the countdown ring has its own label
    await expect(remaining).toBeVisible({ timeout: 60_000 });
    const first = await remaining.textContent();
    await expect.poll(() => remaining.textContent(), { timeout: 10_000 }).not.toBe(first);
  });


  test("C11 camera view shows video with the AI overlay (demo camera)", async ({ page, browserName }) => {
    await page.goto("/intersections/INT-007");
    // The intersection page plays its demo camera directly, with the AI overlay (KAN-191).
    const video = page.getByLabel("Camera feed CAM-007-N");
    await expect(video).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Demo feed", { exact: true })).toBeVisible();
    // Playwright's Firefox build has no H.264 decoder; branded Chrome and Edge play the clip.
    if (browserName !== "firefox") await expect.poll(() => video.evaluate((v) => v.currentTime), { timeout: 20_000 }).toBeGreaterThan(0);
  });


  test("C12 manual override dialog opens and confirms", async ({ page }) => {
    await page.goto("/intersections/INT-008");
    const panel = page.getByRole("region", { name: "Manual override" });
    await panel.getByLabel("Reason").fill("e2e cross-browser check");
    await panel.getByRole("button", { name: "Override" }).click();
    await page.getByRole("alertdialog", { name: "Confirm override" }).getByRole("button", { name: "Confirm" }).click();
    await expect(panel.getByText(/Override sent/)).toBeVisible();
  });


  test("C13 override can be cancelled before it is sent", async ({ page }) => {
    await page.goto("/intersections/INT-009");
    const panel = page.getByRole("region", { name: "Manual override" });
    await panel.getByRole("button", { name: "Override" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Confirm override" });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
  });


  test("C14 emergency alert banner appears on every page", async ({ page }) => {
    await inject((run) => ({ emergencies: [{ key: `${run}-amb`, cameraId: "CAM-001-N", intersectionId: "INT-001", approach: "W", label: "ambulance",
      confidence: 0.8, detectedAt: new Date().toISOString() }] }));
    await expect(page.getByLabel("Emergency alerts").first()).toContainText("Ambulance");
    await page.getByRole("link", { name: "Reports" }).click();
    await expect(page.getByLabel("Emergency alerts").first()).toContainText("Ambulance");
  });


  test("C15 route selection dialog builds the route (then rejected as test)", async ({ page }) => {
    await page.goto("/alerts");
    const item = page.getByLabel("Emergency alerts").last().locator("li").filter({ hasText: "Awaiting route confirmation" }).first();
    await item.getByRole("button", { name: "Choose route" }).click();
    const dialog = page.getByRole("alertdialog", { name: /Emergency at Akbar Chowk/ });
    await dialog.getByRole("button", { name: /Eastbound main road/ }).click();
    await expect(dialog.getByLabel("Route").locator("li")).toHaveCount(4);
    await dialog.getByRole("button", { name: "Reject (false detection)" }).click();
    await expect(dialog).toHaveCount(0);
  });


  test("C16 active alert list updates live", async ({ page }) => {
    await page.goto("/alerts");
    await inject((run) => ({ anomalies: [{ key: `${run}-c16`, intersectionId: "INT-011", laneId: "S1", cameraId: "CAM-011-N", type: "CONGESTION",
      rule: "robust_z", severity: "MEDIUM", detectedAt: new Date().toISOString(), details: { e2e: true } }] }));
    await expect(page.getByLabel("Traffic alerts").getByRole("row").filter({ hasText: "lane S1" }).first()).toBeVisible({ timeout: 45_000 });
  });


  test("C17 acknowledge and resolve an alert", async ({ page }) => {
    await page.goto("/alerts");
    const row = page.getByLabel("Traffic alerts").getByRole("row").filter({ hasText: "lane S1" }).first();
    await row.getByRole("button", { name: "Acknowledge" }).click();
    await expect(row).toContainText("Acknowledged by");
    await row.getByRole("button", { name: "Resolve" }).click();
    await expect(page.getByLabel("Traffic alerts").getByRole("row").filter({ hasText: "lane S1" })).toHaveCount(0);
  });

});

test.describe("ADMIN", () => {
  test.use({ storageState: authFile("ADMIN") });
  test.beforeEach(async ({ page }) => open(page));

  test("C22 PDF download (direct download - Spark plan, no signed URL)", async ({ page }) => {
    await page.getByRole("link", { name: "Reports" }).click();
    const exp = section(page, "Export report");
    await exp.getByLabel("PDF").check();
    const [download] = await Promise.all([page.waitForEvent("download"), exp.getByRole("button", { name: "Download" }).click()]);
    expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  });


  test("C23 admin user form validation and role controls", async ({ page }) => {
    await page.getByRole("link", { name: "Users" }).click();
    const form = page.getByRole("form", { name: "Create user" });
    await form.getByLabel("Email").fill("not-an-email");
    await form.getByLabel("Temporary password").fill("longenough1");
    await form.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("alert")).toContainText("Enter a valid email address.");
    await expect(page.getByLabel(`Role of ${account("ADMIN").email}`)).toBeDisabled();       // own account protected
    await expect(page.getByLabel(`Role of ${account("OPERATOR").email}`)).toBeEnabled();
  });


  test("C24 settings form validates and saves", async ({ page }) => {
    await page.getByRole("link", { name: "Settings" }).click();
    const threshold = page.getByLabel("Confidence threshold");
    const current = await threshold.inputValue();
    await threshold.fill("0.1");
    await page.getByRole("button", { name: "Save" }).click();
    // The browser's own range validation (min 0.30) blocks the request and marks the field invalid.
    expect(await threshold.evaluate((el) => el.validity.rangeUnderflow)).toBe(true);
    await expect(page.getByRole("status")).toHaveCount(0);
    await threshold.fill(current);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toContainText("Saved");
  });


  test("C25 responsive layout without horizontal scrolling", async ({ page }) => {
    for (const path of ["/", "/alerts", "/reports", "/signals", "/cameras", "/users", "/intersections/INT-001"]) {
      await page.goto(path);
      await page.waitForTimeout(2_000);        // live listeners keep the network busy; give the layout time to settle
      expect(await noHorizontalScroll(page), `horizontal scroll on ${path}`).toBe(true);
    }
  });
});

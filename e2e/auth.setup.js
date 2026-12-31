// Signs in once per role and saves the browser state (cookies, localStorage and Firebase's IndexedDB session).
import { test as setup } from "@playwright/test";
import { authFile, login } from "./helpers.js";

for (const role of ["ADMIN", "OPERATOR", "REPORTER"]) {
  setup(`sign in as ${role}`, async ({ page }) => {
    await login(page, role);
    await page.context().storageState({ path: authFile(role), indexedDB: true });
  });
}

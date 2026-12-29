// TID1, TID2, TID5 (DM-04) against the Firebase Auth and Firestore emulators.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { app, client, createUser, resetEmulators } from "./emulator.js";

let clients = [];
const newClient = (label) => { const c = client(label); clients.push(c); return c; };

beforeEach(resetEmulators);
afterEach(async () => { await Promise.all(clients.map((c) => c.close())); clients = []; });

describe("TID1 - Firebase login, ID-token verification and role resolution", () => {
  it("signs in, resolves the OPERATOR role server-side, refuses ADMIN routes and requires a token", async () => {
    const op = await createUser("operator01", "OPERATOR");
    const browser = newClient("tid1");

    await browser.signIn(op.email);                                         // step 1
    const token = await browser.token();
    const me = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`); // step 2
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ uid: op.uid, role: "OPERATOR", displayName: "operator01" });

    const admin = await request(app).get("/api/admin/users").set("Authorization", `Bearer ${token}`); // step 3
    expect(admin.status).toBe(403);

    await browser.signOut();                                                // step 4
    expect(browser.auth.currentUser).toBeNull();
    const anon = await request(app).get("/api/auth/me");
    expect(anon.status).toBe(401);
  });
});

describe("TID2 - invalid credentials and disabled accounts are refused", () => {
  it("rejects a wrong password without issuing a session", async () => {
    const op = await createUser("operator01", "OPERATOR");
    const browser = newClient("tid2a");
    const err = await browser.signIn(op.email, "wrong-password").catch((e) => e);
    // Production (email-enumeration protection) returns invalid-credential, the emulator wrong-password;
    // the login page shows 'Invalid credentials' for both.
    expect(["auth/invalid-credential", "auth/wrong-password"]).toContain(err.code);
    expect(browser.auth.currentUser).toBeNull();
  });

  it("rejects a disabled account", async () => {
    const off = await createUser("disabled01", "OPERATOR", { disabled: true });
    const browser = newClient("tid2b");
    await expect(browser.signIn(off.email)).rejects.toMatchObject({ code: "auth/user-disabled" });
    expect(browser.auth.currentUser).toBeNull();
  });

  it("an admin disabling a signed-in user cuts off their existing token", async () => {
    const adm = await createUser("admin01", "ADMIN");
    const op = await createUser("operator01", "OPERATOR");
    const adminBrowser = newClient("tid2-admin");
    const opBrowser = newClient("tid2-op");
    await adminBrowser.signIn(adm.email);
    await opBrowser.signIn(op.email);
    const opToken = await opBrowser.token();

    const disable = await request(app).post(`/api/admin/users/${op.uid}/disable`)
      .set("Authorization", `Bearer ${await adminBrowser.token()}`);
    expect(disable.status).toBe(200);

    const me = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${opToken}`);
    expect(me.status).toBe(403);
    expect(me.body.error).toBe("account_disabled");
  });

  it("revocation-checked admin routes refuse the token of an admin who was disabled", async () => {
    const adm = await createUser("admin01", "ADMIN");
    const adm2 = await createUser("admin02", "ADMIN");
    const b1 = newClient("tid2-a1");
    const b2 = newClient("tid2-a2");
    await b1.signIn(adm.email);
    await b2.signIn(adm2.email);
    const staleToken = await b2.token();
    await request(app).post(`/api/admin/users/${adm2.uid}/disable`).set("Authorization", `Bearer ${await b1.token()}`);

    const res = await request(app).get("/api/admin/users").set("Authorization", `Bearer ${staleToken}`);
    expect([401, 403]).toContain(res.status);
  });
});

describe("TID5 - a deactivated account cannot sign in (decision-table Rule 2)", () => {
  it("returns user-disabled and no ID token", async () => {
    const off = await createUser("disabled01", "REPORTER", { disabled: true });
    const browser = newClient("tid5");
    const err = await browser.signIn(off.email).catch((e) => e);
    expect(err.code).toBe("auth/user-disabled");     // shown as 'Account disabled' by the login page
    expect(browser.auth.currentUser).toBeNull();
  });
});

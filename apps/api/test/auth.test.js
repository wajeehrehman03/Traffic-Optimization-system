import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

// Fake Firebase Auth: tokens look like "uid:role" or special error tokens.
function fakeAuth() {
  const calls = [];
  return {
    calls,
    async verifyIdToken(token, checkRevoked) {
      calls.push(["verify", checkRevoked]);
      const errors = { expired: "auth/id-token-expired", revoked: "auth/id-token-revoked", disabled: "auth/user-disabled", bad: "auth/argument-error" };
      if (errors[token]) throw Object.assign(new Error(token), { code: errors[token] });
      const [uid, role] = token.split(":");
      return { uid, role, email: `${uid}@tos.test` };
    },
    async createUser({ email }) { calls.push(["createUser", email]); return { uid: "new1" }; },
    async setCustomUserClaims(uid, claims) { calls.push(["claims", uid, claims.role]); },
    async revokeRefreshTokens(uid) { calls.push(["revoke", uid]); },
    async updateUser(uid, data) { calls.push(["updateUser", uid, data.disabled]); },
  };
}

function fakeStore() {
  const users = { op1: { displayName: "Operator 01", active: true }, admin1: { displayName: "Admin", active: true },
    off1: { displayName: "Disabled", active: false } };
  const audits = [];
  return {
    users, audits,
    async getUser(uid) { return users[uid] ? { uid, ...users[uid] } : null; },
    async listUsers() { return Object.entries(users).map(([uid, u]) => ({ uid, ...u })); },
    async setUser(uid, data) { users[uid] = data; },
    async updateUser(uid, data) { users[uid] = { ...users[uid], ...data }; },
    async addAudit(e) { audits.push(e); },
    now: () => "NOW",
  };
}

let auth, store, app;
beforeEach(() => {
  auth = fakeAuth();
  store = fakeStore();
  app = createApp({ deps: { auth, store } });
});

describe("GET /api/auth/me (TID1, TID2)", () => {
  it("returns uid, role and profile for a valid token", async () => {
    const res = await request(app).get("/api/auth/me").set("Authorization", "Bearer op1:OPERATOR");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ uid: "op1", role: "OPERATOR", displayName: "Operator 01" });
  });
  it.each([
    [undefined, 401, "missing_token"],
    ["Basic abc", 401, "missing_token"],
    ["Bearer bad", 401, "invalid_token"],
    ["Bearer expired", 401, "token_expired"],
  ])("rejects header %s", async (header, status, error) => {
    const req = request(app).get("/api/auth/me");
    if (header) req.set("Authorization", header);
    const res = await req;
    expect(res.status).toBe(status);
    expect(res.body.error).toBe(error);
  });
  it("refuses a deactivated profile", async () => {
    const res = await request(app).get("/api/auth/me").set("Authorization", "Bearer off1:OPERATOR");
    expect(res.status).toBe(403);
  });
  it("ignores role claims that are not one of the three TOS roles", async () => {
    const res = await request(app).get("/api/auth/me").set("Authorization", "Bearer op1:SUPERUSER");
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("no_role");
  });
});

describe("/api/admin/users (role enforcement, revocation)", () => {
  it("is forbidden for OPERATOR and REPORTER", async () => {
    for (const role of ["OPERATOR", "REPORTER"]) {
      const res = await request(app).get("/api/admin/users").set("Authorization", `Bearer op1:${role}`);
      expect(res.status).toBe(403);
    }
  });
  it("checks revocation and disabled accounts on admin routes", async () => {
    await request(app).get("/api/admin/users").set("Authorization", "Bearer admin1:ADMIN");
    expect(auth.calls).toContainEqual(["verify", true]);
    const revoked = await request(app).get("/api/admin/users").set("Authorization", "Bearer revoked");
    expect(revoked.status).toBe(401);
    const disabled = await request(app).get("/api/admin/users").set("Authorization", "Bearer disabled");
    expect(disabled.status).toBe(403);
  });
  it("creates a user with a role claim, profile and audit entry", async () => {
    const res = await request(app).post("/api/admin/users").set("Authorization", "Bearer admin1:ADMIN")
      .send({ email: "rep2@tos.test", password: "longenough1", displayName: "Reporter 2", role: "REPORTER" });
    expect(res.status).toBe(201);
    expect(auth.calls).toContainEqual(["claims", "new1", "REPORTER"]);
    expect(store.users.new1).toMatchObject({ role: "REPORTER", active: true });
    expect(store.audits[0]).toMatchObject({ action: "USER_CREATED", actorUid: "admin1" });
  });
  it("validates email, password length and role", async () => {
    const send = (body) => request(app).post("/api/admin/users").set("Authorization", "Bearer admin1:ADMIN").send(body);
    expect((await send({ email: "x", password: "longenough1", role: "ADMIN" })).body.error).toBe("invalid_email");
    expect((await send({ email: "a@b.co", password: "short", role: "ADMIN" })).body.error).toBe("weak_password");
    expect((await send({ email: "a@b.co", password: "longenough1", role: "ROOT" })).body.error).toBe("invalid_role");
  });
  it("disabling a user revokes sessions and marks the profile inactive", async () => {
    const res = await request(app).post("/api/admin/users/op1/disable").set("Authorization", "Bearer admin1:ADMIN");
    expect(res.status).toBe(200);
    expect(auth.calls).toContainEqual(["updateUser", "op1", true]);
    expect(auth.calls).toContainEqual(["revoke", "op1"]);
    expect(store.users.op1).toMatchObject({ active: false, revokeTime: "NOW" });
  });
  it("changing a role updates the claim and forces a new sign-in", async () => {
    const res = await request(app).patch("/api/admin/users/op1/role").set("Authorization", "Bearer admin1:ADMIN")
      .send({ role: "REPORTER" });
    expect(res.status).toBe(200);
    expect(auth.calls).toContainEqual(["claims", "op1", "REPORTER"]);
    expect(auth.calls).toContainEqual(["revoke", "op1"]);
  });
  it("an administrator cannot demote or disable their own account", async () => {
    const role = await request(app).patch("/api/admin/users/admin1/role").set("Authorization", "Bearer admin1:ADMIN").send({ role: "REPORTER" });
    const off = await request(app).post("/api/admin/users/admin1/disable").set("Authorization", "Bearer admin1:ADMIN");
    expect([role.body.error, off.body.error]).toEqual(["cannot_modify_self", "cannot_modify_self"]);
    expect(store.users.admin1.active).toBe(true);
  });
  it("an existing email returns 409", async () => {
    auth.createUser = async () => { throw Object.assign(new Error("exists"), { code: "auth/email-already-exists" }); };
    const res = await request(app).post("/api/admin/users").set("Authorization", "Bearer admin1:ADMIN")
      .send({ email: "op1@tos.test", password: "longenough1", role: "OPERATOR" });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("email_exists");
  });
});

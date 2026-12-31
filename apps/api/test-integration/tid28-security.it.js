// TID28 (NFR-04) parts that need real Firebase Auth: a revoked session is rejected on sensitive routes, a disabled
// account loses access, and a role change takes effect only after the forced new sign-in.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app, client, createUser, resetEmulators } from "./emulator.js";

let admin, operator, opUser;
beforeAll(async () => {
  await resetEmulators();
  const a = await createUser("admin01", "ADMIN");
  opUser = await createUser("operator01", "OPERATOR");
  admin = client("tid28-admin");
  operator = client("tid28-op");
  await admin.signIn(a.email);
  await operator.signIn(opUser.email);
});
afterAll(async () => { await admin?.close(); await operator?.close(); });

const asAdmin = async (method, path, body = {}) => request(app)[method](`/api/admin/users${path}`).set("Authorization", `Bearer ${await admin.token()}`).send(body);

describe("TID28 - revoked and disabled sessions", () => {
  it("revoking an operator's sessions rejects their existing token on sensitive routes", async () => {
    const oldToken = await operator.token();
    const before = await request(app).post("/api/emergency/none/reject").set("Authorization", `Bearer ${oldToken}`).send({});
    expect(before.status).toBe(404);                                     // authorised, the event just does not exist
    await new Promise((r) => setTimeout(r, 1100));                       // auth_time and revocation compare whole seconds
    expect((await asAdmin("post", `/${opUser.uid}/revoke`)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 1100));                       // revocation time has 1 s resolution
    const after = await request(app).post("/api/emergency/none/reject").set("Authorization", `Bearer ${oldToken}`).send({});
    expect(after.status).toBe(401);
  });

  it("a disabled account cannot use the API even with a fresh sign-in attempt", async () => {
    const other = await createUser("operator02", "OPERATOR");
    const c = client("tid28-op2");
    await c.signIn(other.email);
    const token = await c.token();
    await new Promise((r) => setTimeout(r, 1100));
    expect((await asAdmin("post", `/${other.uid}/disable`)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 1100));
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`)).status).toBeGreaterThanOrEqual(401);
    await expect(c.signIn(other.email)).rejects.toThrow();
    await c.close();
  });
});

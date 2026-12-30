import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

const auth = { async verifyIdToken(token) { const [uid, role] = token.split(":"); return { uid, role }; } };
let store, app;
beforeEach(() => {
  store = {
    alerts: { a1: { status: "ACTIVE" }, a2: { status: "RESOLVED" } }, audits: [],
    async transitionAnomaly(id, from, to, uid, note) {
      const a = store.alerts[id];
      if (!a) return null;
      if (!from.includes(a.status)) return false;
      Object.assign(a, { status: to, by: uid, note });
      return true;
    },
    async addAudit(e) { store.audits.push(e); },
  };
  app = createApp({ deps: { auth, store } });
});
const post = (path, body = {}, token = "op1:OPERATOR") => request(app).post(`/api/anomalies/${path}`).set("Authorization", `Bearer ${token}`).send(body);

describe("alert centre actions (AD-02)", () => {
  it("acknowledge then resolve, storing who did it and an audit entry", async () => {
    expect((await post("a1/acknowledge")).body).toEqual({ id: "a1", status: "ACKNOWLEDGED" });
    expect((await post("a1/resolve", { note: "tow truck cleared it" })).body.status).toBe("RESOLVED");
    expect(store.alerts.a1).toMatchObject({ status: "RESOLVED", by: "op1", note: "tow truck cleared it" });
    expect(store.audits.map((a) => a.action)).toEqual(["ANOMALY_ACKNOWLEDGED", "ANOMALY_RESOLVED"]);
  });
  it("refuses invalid transitions and unknown alerts or actions", async () => {
    expect((await post("a2/acknowledge")).status).toBe(409);
    expect((await post("nope/resolve")).status).toBe(404);
    expect((await post("a1/delete")).status).toBe(404);
  });
  it("is limited to ADMIN and OPERATOR", async () => {
    expect((await post("a1/resolve", {}, "rep1:REPORTER")).status).toBe(403);
  });
});

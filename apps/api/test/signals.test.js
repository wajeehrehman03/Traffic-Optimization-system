import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

const auth = { async verifyIdToken(token) { const [uid, role] = token.split(":"); return { uid, role }; } };
let store, app;
beforeEach(() => {
  store = {
    commands: [], audits: [],
    async getIntersection(id) { return id === "INT-001" ? { id } : null; },
    async createCommand(c) { store.commands.push(c); return `cmd${store.commands.length}`; },
    async addAudit(e) { store.audits.push(e); },
  };
  app = createApp({ deps: { auth, store } });
});
const post = (path, body, token = "op1:OPERATOR") =>
  request(app).post(`/api/signals/INT-001/${path}`).set("Authorization", `Bearer ${token}`).send(body);

describe("manual override API (DM-03)", () => {
  it("queues an override command with a 60 s delivery window and audits it", async () => {
    const before = Date.now();
    const res = await post("override", { phase: "NS", durationSec: 300, reason: "accident clearance" });
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ commandId: "cmd1", type: "OVERRIDE", status: "PENDING",
      payload: { phase: "NS", durationSec: 300, reason: "accident clearance" } });
    const c = store.commands[0];
    expect(c).toMatchObject({ intersectionId: "INT-001", createdBy: "op1", status: "PENDING" });
    expect(c.validUntilMs - c.createdAtMs).toBe(60_000);
    expect(c.createdAtMs).toBeGreaterThanOrEqual(before);
    expect(store.audits[0]).toMatchObject({ action: "MANUAL_OVERRIDE_REQUESTED", details: { commandId: "cmd1", phase: "NS" } });
  });
  it("defaults to 5 minutes and validates phase, duration and reason", async () => {
    expect((await post("override", { phase: "EW" })).body.payload.durationSec).toBe(300);
    expect((await post("override", { phase: "XY" })).body.error).toBe("invalid_phase");
    expect((await post("override", { phase: "NS", durationSec: 30 })).body.error).toBe("invalid_duration");
    expect((await post("override", { phase: "NS", durationSec: 3600 })).body.error).toBe("invalid_duration");
    expect((await post("override", { phase: "NS", reason: "x".repeat(201) })).body.error).toBe("invalid_reason");
  });
  it("release queues a RELEASE command", async () => {
    const res = await post("release", {});
    expect(res.status).toBe(202);
    expect(store.commands[0].type).toBe("RELEASE");
  });
  it("REPORTER cannot override; unknown intersections are 404", async () => {
    expect((await post("override", { phase: "NS" }, "rep1:REPORTER")).status).toBe(403);
    const res = await request(app).post("/api/signals/INT-404/override").set("Authorization", "Bearer op1:OPERATOR").send({ phase: "NS" });
    expect(res.status).toBe(404);
  });
});

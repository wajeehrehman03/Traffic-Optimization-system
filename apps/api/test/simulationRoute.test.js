import request from "supertest";
import { expect, test } from "vitest";
import { createApp } from "../src/app.js";

const T0 = Date.parse("2027-01-02T13:00:00Z");
const users = { admin: { uid: "a1", role: "ADMIN" }, op: { uid: "o1", role: "OPERATOR" }, rep: { uid: "r1", role: "REPORTER" } };
const auth = { verifyIdToken: async (t) => { if (!users[t]) throw Object.assign(new Error("bad"), { code: "auth/argument-error" }); return users[t]; } };

function setup() {
  let sim = null;
  const audits = [];
  const applied = [];
  const store = { getSimulation: async () => sim, putSimulation: async (s) => { sim = s; }, addAudit: async (a) => audits.push(a), getUser: async () => ({ active: true }) };
  const ok = async () => ({ duplicate: false, written: true });
  const traffic = { listIntersectionLimits: async () => [{ id: "INT-002" }, { id: "INT-001" }], applyState: async (s) => { applied.push(s.intersectionId); return { duplicate: false }; },
    applySignal: ok, applyModeChange: ok, extendGreen: ok, applySnapshot: ok, updateCameraStatus: async () => true, createEmergency: ok, upsertAnomaly: ok,
    updateEmergencyStatus: ok, recordCommandResult: ok, takeCommands: async () => [], previewCameras: async () => [], writePreview: ok };
  const app = createApp({ corsOrigins: "http://localhost", deps: { auth, store, traffic } });
  return { app, audits, applied, getSim: () => sim };
}
const as = (t) => ({ Authorization: `Bearer ${t}` });

test("REPORTER sees Demo Mode status but cannot control it", async () => {
  const { app } = setup();
  const res = await request(app).get("/api/simulation").set(as("rep"));
  expect(res.status).toBe(200);
  expect(res.body.status).toBe("STOPPED");
  expect(res.body.scenarios).toEqual(expect.arrayContaining(["emergency", "accident", "camera_failure", "congestion", "road_blockage", "wrong_way"]));
  expect((await request(app).post("/api/simulation").set(as("rep")).send({ action: "start" })).status).toBe(403);
  expect((await request(app).get("/api/simulation")).status).toBe(401);
});

test("OPERATOR starts Demo Mode: immediate tick for every intersection, audited", async () => {
  const { app, audits, applied, getSim } = setup();
  const res = await request(app).post("/api/simulation").set(as("op")).send({ action: "start", profile: "peak", minutes: 20 });
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ status: "RUNNING", profile: "peak" });
  expect(applied.sort()).toEqual(["INT-001", "INT-002"]);
  expect(audits[0]).toMatchObject({ actorUid: "o1", action: "SIMULATION_START" });
  expect(getSim().state.its["INT-001"]).toBeTruthy();
  expect((await request(app).post("/api/simulation").set(as("op")).send({ action: "start", minutes: 999 })).body.error).toBe("invalid_minutes");
});

test("scenario needs a running simulation; accident is recorded as an effect and an alert", async () => {
  const { app, getSim } = setup();
  expect((await request(app).post("/api/simulation/scenario").set(as("admin")).send({ type: "accident", intersectionId: "INT-002" })).status).toBe(400);
  await request(app).post("/api/simulation").set(as("admin")).send({ action: "start" });
  const res = await request(app).post("/api/simulation/scenario").set(as("admin")).send({ type: "accident", intersectionId: "INT-002" });
  expect(res.status).toBe(201);
  expect(res.body).toMatchObject({ anomaliesWritten: 1, simulation: { effects: [{ type: "accident", intersectionId: "INT-002" }] } });
  expect(getSim().state.effects).toHaveLength(1);
});

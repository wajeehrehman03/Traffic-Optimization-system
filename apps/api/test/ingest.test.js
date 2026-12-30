import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { localHour, meanDensity } from "../src/trafficStore.js";

function fakeTraffic() {
  const calls = { state: [], snapshots: [], cameras: [] };
  return {
    calls,
    async applyState(s, meta) { calls.state.push([s, meta]); return { duplicate: s.seq === 99 }; },
    async applySnapshot(s, meta) { calls.snapshots.push([s, meta]); return { duplicate: s.seq === 1 }; },
    async updateCameraStatus(c) { calls.cameras.push(c); return c.id !== "CAM-404-N"; },
    async listCameras() { return [{ id: "CAM-001-N", intersectionId: "INT-001", approach: "N", rtspHost: "h/p" }]; },
    async previewCameras() { return ["CAM-001-N"]; },
    async getSettings() { return { emergencyThreshold: 0.6, emergencyFrames: 3 }; },
    async listIntersectionLimits() { return [{ id: "INT-001", minGreenSec: 15, maxGreenSec: 45 }]; },
    async applySignal(e) { calls.signals = [...(calls.signals || []), e]; return { duplicate: e.seq === 7 }; },
    async extendGreen(e) { calls.extends = [...(calls.extends || []), e]; return { duplicate: false }; },
    async applyModeChange(e) { calls.modes = [...(calls.modes || []), e]; return { duplicate: false }; },
    async takeCommands(ids) { calls.took = ids; return ids?.includes("INT-001") ? [{ id: "c1", type: "OVERRIDE" }] : []; },
    async recordCommandResult(r) { calls.results = [...(calls.results || []), r]; return true; },
    async upsertAnomaly(a) { calls.anomalies = [...(calls.anomalies || []), a]; return { written: a.key !== "same" }; },
    async updateEmergencyStatus(u) { calls.updates = [...(calls.updates || []), u]; return true; },
    async createEmergency(e) { calls.emergencies = [...(calls.emergencies || []), e]; return { duplicate: e.key === "dup" }; },
    async writePreview(p) { calls.previews = [...(calls.previews || []), p]; },
  };
}

const lane = { count: 3, weighted: 3, density: 0.5, queue: 1, colour: "amber", meanSpeed: null, metric: false };
const envelope = (extra = {}) => ({ workerId: "site-1", bootId: "abc123", seq: 5, ...extra });
const state = { intersectionId: "INT-001", seq: 5, lanes: { N1: lane }, classCounts: { car: 3 }, capturedAt: "2026-12-30T10:00:00.000Z" };
const snap = (seq) => ({ intersectionId: "INT-001", seq, windowEnd: "2026-12-30T10:01:00.000Z",
  lanes: { N1: { count: 4, avgDensity: 0.4, maxQueue: 2 } }, classCounts: { car: 4 }, vehicles: 4 });

let traffic, app;
beforeEach(() => {
  traffic = fakeTraffic();
  app = createApp({ deps: { auth: {}, store: {}, traffic, workerToken: "worker-secret" } });
});
const ingest = (body, token = "worker-secret") =>
  request(app).post("/api/traffic/ingest").set("Authorization", `Bearer ${token}`).send(body);

describe("worker authentication", () => {
  it("rejects a missing or wrong worker token", async () => {
    expect((await request(app).post("/api/traffic/ingest").send(envelope())).status).toBe(401);
    expect((await ingest(envelope(), "worker-secreT")).status).toBe(401);
    expect((await ingest(envelope(), "x")).status).toBe(401);
  });
  it("refuses Firebase user tokens: ingest is for the worker only", async () => {
    expect((await ingest(envelope(), "admin1:ADMIN")).status).toBe(401);
  });
  it("returns 503 when the API has no worker token configured", async () => {
    const bare = createApp({ deps: { auth: {}, store: {}, traffic, workerToken: "" } });
    expect((await request(bare).post("/api/traffic/ingest").set("Authorization", "Bearer x").send(envelope())).status).toBe(503);
  });
});

describe("POST /api/traffic/ingest", () => {
  it("applies state, snapshots and camera status and returns configuration on request", async () => {
    const res = await ingest(envelope({ state, snapshots: [snap(1), snap(2)], wantConfig: true,
      cameras: [{ id: "CAM-001-N", status: "ACTIVE", lastFrameAt: "2026-12-30T10:00:00.000Z" }, { id: "CAM-404-N", status: "ACTIVE" }] }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, seq: 5, stateDuplicate: false, snapshotsApplied: 1, unknownCameras: ["CAM-404-N"] });
    expect(res.body.cameras[0].id).toBe("CAM-001-N");
    expect(res.body.intersections).toEqual([{ id: "INT-001", minGreenSec: 15, maxGreenSec: 45 }]);
    expect(res.body.settings).toEqual({ emergencyThreshold: 0.6, emergencyFrames: 3 });
    expect(traffic.calls.state[0][1]).toEqual({ workerId: "site-1", bootId: "abc123" });
    expect(traffic.calls.snapshots).toHaveLength(2);
  });

  it("reports duplicate state without failing (retried uplink)", async () => {
    const res = await ingest(envelope({ seq: 99, state: { ...state, seq: 99 } }));
    expect(res.body.stateDuplicate).toBe(true);
  });

  it("accepts a heartbeat-only message", async () => {
    const res = await ingest(envelope({ cameras: [{ id: "CAM-001-N", status: "OFFLINE", lastFrameAt: null }] }));
    expect(res.status).toBe(200);
    expect(traffic.calls.state).toHaveLength(0);
  });

  it.each([
    [{ workerId: "bad id!" }, "invalid_envelope"],
    [{ seq: 0 }, "invalid_envelope"],
    [{ state: { ...state, intersectionId: "X" } }, "invalid_state"],
    [{ state: { ...state, lanes: { N1: { ...lane, density: 1.5 } } } }, "invalid_state"],
    [{ state: { ...state, lanes: {} } }, "invalid_state"],
    [{ snapshots: Array.from({ length: 13 }, (_, i) => snap(i + 1)) }, "invalid_snapshots"],
    [{ snapshots: [{ ...snap(1), windowEnd: "yesterday" }] }, "invalid_snapshots"],
    [{ cameras: [{ id: "CAM-001-N", status: "BROKEN" }] }, "invalid_cameras"],
  ])("rejects malformed payload %#", async (extra, error) => {
    const res = await ingest(envelope(extra));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(error);
    expect(traffic.calls.state).toHaveLength(0);
  });
});

describe("annotated previews (VD-04)", () => {
  const frame = (cameraId) => ({ cameraId, jpeg: "QUJD", capturedAt: "2026-12-30T10:00:00.000Z", vehicles: 3 });
  it("writes previews only for watched cameras and tells the worker which cameras are watched", async () => {
    const res = await ingest(envelope({ previews: [frame("CAM-001-N"), frame("CAM-001-E")] }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ previewsWritten: 1, previewCameras: ["CAM-001-N"] });
    expect(traffic.calls.previews.map((p) => p.cameraId)).toEqual(["CAM-001-N"]);
  });
  it.each([
    [{ jpeg: "not base64!" }], [{ jpeg: "A".repeat(300_004) }], [{ capturedAt: "now" }], [{ cameraId: "CAM-1" }],
  ])("rejects malformed preview %#", async (bad) => {
    const res = await ingest(envelope({ previews: [{ ...frame("CAM-001-N"), ...bad }] }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_previews");
  });
});

describe("signal events (SC-02, SC-04)", () => {
  const ev = (seq, extra = {}) => ({ intersectionId: "INT-001", seq, ts: "2026-12-30T10:00:00.000Z", oldPhase: "NS",
    newPhase: "EW", source: "FIXED_FALLBACK", reason: "fixed-time plan", greenSec: 30, yellowSec: 3, allRedSec: 2, ...extra });
  it("applies each phase change once", async () => {
    const res = await ingest(envelope({ signals: [ev(6), ev(7)] }));
    expect(res.status).toBe(200);
    expect(res.body.signalsApplied).toBe(1);
    expect(traffic.calls.signals.map((e) => e.seq)).toEqual([6, 7]);
  });
  it.each([
    [{ newPhase: "NONE" }], [{ newPhase: "XY" }], [{ source: "MAGIC" }], [{ greenSec: 900 }], [{ ts: "later" }],
    [{ reason: "x".repeat(201) }], [{ seq: 0 }], [{ type: "SKIP" }],
  ])("rejects malformed signal event %#", async (bad) => {
    const res = await ingest(envelope({ signals: [ev(1, bad)] }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_signals");
  });
});

describe("adaptive extensions (SC-01)", () => {
  it("routes EXTEND events to the countdown update, not to the audit log", async () => {
    const ext = { intersectionId: "INT-001", seq: 9, ts: "2026-12-30T10:00:00.000Z", oldPhase: "NS", newPhase: "NS",
      source: "ADAPTIVE", reason: "current phase still has the higher priority", greenSec: 25, yellowSec: 3,
      allRedSec: 2, type: "EXTEND" };
    const res = await ingest(envelope({ signals: [ext] }));
    expect(res.status).toBe(200);
    expect(traffic.calls.extends).toHaveLength(1);
    expect(traffic.calls.signals).toBeUndefined();
  });
});

describe("signal commands (DM-03)", () => {
  it("delivers pending commands for the worker's intersections and records results", async () => {
    const res = await ingest(envelope({ intersectionIds: ["INT-001"], commandResults: [{ id: "c0", status: "APPLIED", detail: "NS held" }] }));
    expect(res.status).toBe(200);
    expect(res.body.commands).toEqual([{ id: "c1", type: "OVERRIDE" }]);
    expect(traffic.calls.results).toEqual([{ id: "c0", status: "APPLIED", detail: "NS held" }]);
  });
  it("routes MODE_CHANGE events to the audited mode change", async () => {
    const e = { intersectionId: "INT-001", seq: 4, ts: "2026-12-30T10:00:00.000Z", at: "2026-12-30T10:00:05.000Z",
      oldPhase: "NS", newPhase: "NS", source: "MANUAL", reason: "manual override: test", greenSec: 305, yellowSec: 3,
      allRedSec: 2, type: "MODE_CHANGE" };
    await ingest(envelope({ signals: [e] }));
    expect(traffic.calls.modes).toHaveLength(1);
  });
  it.each([[{ intersectionIds: ["X"] }, "invalid_envelope"], [{ commandResults: [{ id: "c1", status: "MAYBE" }] }, "invalid_command_results"]])(
    "rejects %j", async (extra, error) => {
      const res = await ingest(envelope(extra));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe(error);
    });
});

describe("emergency events (EV-01)", () => {
  const em = (extra = {}) => ({ key: "CAM-001-N-17", cameraId: "CAM-001-N", intersectionId: "INT-001", approach: "N",
    laneId: "N1", label: "ambulance", confidence: 0.72, detectedAt: "2026-12-30T10:00:00.000Z", ...extra });
  it("creates each confirmed emergency once", async () => {
    const res = await ingest(envelope({ emergencies: [em(), em({ key: "dup" })] }));
    expect(res.status).toBe(200);
    expect(res.body.emergenciesCreated).toBe(1);
  });
  it("passes corridor status updates on", async () => {
    await ingest(envelope({ emergencyUpdates: [{ eventId: "e1", status: "ACTIVE", at: "2026-12-30T10:00:00.000Z" }] }));
    expect(traffic.calls.updates).toEqual([{ eventId: "e1", status: "ACTIVE", at: "2026-12-30T10:00:00.000Z" }]);
    const bad = await ingest(envelope({ emergencyUpdates: [{ eventId: "e1", status: "CANCELLED", at: "2026-12-30T10:00:00.000Z" }] }));
    expect(bad.body.error).toBe("invalid_emergency_updates");
  });
  it.each([[{ label: "taxi" }], [{ confidence: 1.4 }], [{ approach: "X" }], [{ cameraId: "C1" }], [{ detectedAt: "soon" }]])(
    "rejects malformed emergency %#", async (bad) => {
      const res = await ingest(envelope({ emergencies: [em(bad)] }));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("invalid_emergencies");
    });
});

describe("anomaly alerts (AD-01)", () => {
  const an = (extra = {}) => ({ key: "CAM-001-N-1-1", intersectionId: "INT-001", laneId: "N1", cameraId: "CAM-001-N",
    type: "CONGESTION", rule: "robust_z", severity: "MEDIUM", detectedAt: "2026-12-30T10:00:00.000Z", details: { z: 4.2 }, ...extra });
  it("stores new or upgraded alerts", async () => {
    const res = await ingest(envelope({ anomalies: [an(), an({ key: "same" })] }));
    expect(res.status).toBe(200);
    expect(res.body.anomaliesWritten).toBe(1);
  });
  it.each([[{ type: "PARTY" }], [{ severity: "EXTREME" }], [{ laneId: "lane one" }], [{ detectedAt: "now" }],
    [{ details: { blob: "x".repeat(600) } }]])("rejects malformed anomaly %#", async (bad) => {
    const res = await ingest(envelope({ anomalies: [an(bad)] }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_anomalies");
  });
});

describe("helpers", () => {
  it("uses Asia/Karachi local hours for hourly aggregate keys", () => {
    const h = localHour(Date.parse("2026-12-30T19:30:00Z"));   // 00:30 on 31 Dec in Lahore
    expect(h).toMatchObject({ key: "2026123100", hour: 0, weekday: 4 });
    expect(new Date(h.hourStartMs).toISOString()).toBe("2026-12-30T19:00:00.000Z");
  });
  it("averages lane densities", () => {
    expect(meanDensity({ N1: { density: 0.2 }, E1: { density: 0.6 } })).toBe(0.4);
    expect(meanDensity({ N1: { avgDensity: 0.3 } })).toBe(0.3);
    expect(meanDensity({})).toBe(0);
  });
});

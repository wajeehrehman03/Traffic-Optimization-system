// Ingest writes against the Firestore emulator (S2-6): state merge, duplicates, snapshot + hourly aggregate, cameras.
import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { firestoreTrafficStore } from "../src/trafficStore.js";
import { auth, db, resetEmulators } from "./emulator.js";
import { firestoreStore } from "../src/store.js";

const TOKEN = "emulator-worker-token";
const app = createApp({ deps: { auth, store: firestoreStore(db), traffic: firestoreTrafficStore(db), workerToken: TOKEN } });
const ingest = (body) => request(app).post("/api/traffic/ingest").set("Authorization", `Bearer ${TOKEN}`).send(body);
const lane = (density, count = 2, queue = 0) => ({ count, weighted: count, density, queue, colour: "green", meanSpeed: null, metric: false });
const snap = (seq, minute, vehicles, car) => ({
  intersectionId: "INT-001", seq, windowEnd: `2026-12-30T10:${String(minute).padStart(2, "0")}:00.000Z`,
  lanes: { N1: { count: vehicles, avgDensity: 0.4, maxQueue: seq }, E1: { count: 0, avgDensity: 0.2, maxQueue: 0 } },
  classCounts: { car, bus: vehicles - car }, vehicles,
});

beforeEach(async () => {
  await resetEmulators();
  await db.collection("cameras").doc("CAM-001-N").set({ intersectionId: "INT-001", approach: "N", rtspHost: "h/p", status: "PENDING", calibration: { status: "UNCALIBRATED" } });
});

describe("ingest -> Firestore", () => {
  it("merges the live state with overall density and colour, and ignores stale sequence numbers", async () => {
    await ingest({ workerId: "site-1", bootId: "b1", seq: 2, state: { intersectionId: "INT-001", seq: 2, lanes: { N1: lane(0.8), E1: lane(0.6) } } });
    let doc = (await db.collection("currentTrafficState").doc("INT-001").get()).data();
    expect(doc).toMatchObject({ density: 0.7, colour: "amber", seq: 2, source: "worker" });

    const stale = await ingest({ workerId: "site-1", bootId: "b1", seq: 1, state: { intersectionId: "INT-001", seq: 1, lanes: { N1: lane(0.1) } } });
    expect(stale.body.stateDuplicate).toBe(true);
    doc = (await db.collection("currentTrafficState").doc("INT-001").get()).data();
    expect(doc.density).toBe(0.7);

    const restarted = await ingest({ workerId: "site-1", bootId: "b2", seq: 1, state: { intersectionId: "INT-001", seq: 1, lanes: { N1: lane(0.1) } } });
    expect(restarted.body.stateDuplicate).toBe(false);   // new worker run: sequence numbers restart
  });

  it("writes each snapshot once and accumulates the local-hour aggregate", async () => {
    const first = await ingest({ workerId: "site-1", bootId: "b1", seq: 1, snapshots: [snap(1, 1, 5, 3), snap(2, 2, 3, 3)] });
    expect(first.body.snapshotsApplied).toBe(2);
    const retry = await ingest({ workerId: "site-1", bootId: "b1", seq: 2, snapshots: [snap(2, 2, 3, 3)] });
    expect(retry.body.snapshotsApplied).toBe(0);

    expect((await db.collection("trafficSnapshots").get()).size).toBe(2);
    const hour = (await db.collection("hourlyAggregates").doc("INT-001_2026123015").get()).data();  // 10:xx UTC = 15:xx PKT
    expect(hour).toMatchObject({ vehicles: 8, samples: 2, maxQueue: 2, hour: 15, classCounts: { car: 6, bus: 2 } });
    expect(hour.sumDensity).toBeCloseTo(0.6, 6);
  });

  it("updates camera status and heartbeat, and returns registered cameras on request", async () => {
    const res = await ingest({ workerId: "site-1", seq: 1, wantConfig: true,
      cameras: [{ id: "CAM-001-N", status: "ACTIVE", lastFrameAt: "2026-12-30T10:00:00.000Z" }, { id: "CAM-009-S", status: "ACTIVE" }] });
    expect(res.body.unknownCameras).toEqual(["CAM-009-S"]);
    expect(res.body.cameras).toEqual([{ id: "CAM-001-N", intersectionId: "INT-001", approach: "N", rtspHost: "h/p", calibration: "UNCALIBRATED" }]);
    const cam = (await db.collection("cameras").doc("CAM-001-N").get()).data();
    expect(cam.status).toBe("ACTIVE");
    expect(cam.lastHeartbeat.toDate().toISOString()).toBe("2026-12-30T10:00:00.000Z");
  });

  it("records a phase change in signalEvents and sets the live signal state once (SC-02/SC-04)", async () => {
    const ev = { intersectionId: "INT-001", seq: 1, ts: "2026-12-30T10:00:00.000Z", oldPhase: "NS", newPhase: "EW",
      source: "FIXED_FALLBACK", reason: "fixed-time plan", greenSec: 30, yellowSec: 3, allRedSec: 2 };
    await ingest({ workerId: "site-1", bootId: "b1", seq: 1, signals: [ev] });
    const retry = await ingest({ workerId: "site-1", bootId: "b1", seq: 2, signals: [ev] });
    expect(retry.body.signalsApplied).toBe(0);
    const events = await db.collection("signalEvents").get();
    expect(events.size).toBe(1);
    expect(events.docs[0].data()).toMatchObject({ intersectionId: "INT-001", source: "FIXED_FALLBACK", oldPhase: "NS", newPhase: "EW" });
    const live = (await db.collection("currentTrafficState").doc("INT-001").get()).data();
    expect(live.signal).toMatchObject({ phase: "EW", mode: "FIXED_FALLBACK", yellowSec: 3, allRedSec: 2 });
    expect(live.signal.greenEndsAt.toMillis() - live.signal.greenStart.toMillis()).toBe(30_000);
  });

  it("an adaptive extension moves greenEndsAt of the same green only (SC-01)", async () => {
    const start = { intersectionId: "INT-001", seq: 1, ts: "2026-12-30T10:00:00.000Z", oldPhase: "EW", newPhase: "NS",
      source: "ADAPTIVE", reason: "queue 3 -> 16 s green", greenSec: 16, yellowSec: 3, allRedSec: 2 };
    await ingest({ workerId: "site-1", bootId: "b9", seq: 1, signals: [start] });
    await ingest({ workerId: "site-1", bootId: "b9", seq: 2,
      signals: [{ ...start, seq: 2, type: "EXTEND", oldPhase: "NS", greenSec: 21 }] });
    const sig = (await db.collection("currentTrafficState").doc("INT-001").get()).data().signal;
    expect(sig.greenEndsAt.toMillis() - sig.greenStart.toMillis()).toBe(21_000);
    const stale = await ingest({ workerId: "site-1", bootId: "b9", seq: 3,
      signals: [{ ...start, seq: 3, type: "EXTEND", ts: "2026-12-30T09:59:00.000Z", oldPhase: "NS", greenSec: 40 }] });
    expect(stale.body.signalsApplied).toBe(0);
    expect((await db.collection("signalEvents").get()).size).toBe(1);
  });

  it("override command lifecycle: PENDING -> DELIVERED once -> APPLIED, expired commands never delivered (DM-03)", async () => {
    const store = firestoreStore(db);
    const now = Date.now();
    const id = await store.createCommand({ intersectionId: "INT-001", type: "OVERRIDE", payload: { phase: "NS", durationSec: 300 },
      status: "PENDING", createdBy: "op1", createdAtMs: now, validUntilMs: now + 60_000 });
    const old = await store.createCommand({ intersectionId: "INT-001", type: "OVERRIDE", payload: { phase: "EW", durationSec: 60 },
      status: "PENDING", createdBy: "op1", createdAtMs: now - 120_000, validUntilMs: now - 60_000 });
    const first = await ingest({ workerId: "site-1", seq: 1, intersectionIds: ["INT-001"] });
    expect(first.body.commands.map((c) => c.id)).toEqual([id]);
    const again = await ingest({ workerId: "site-1", seq: 2, intersectionIds: ["INT-001"] });
    expect(again.body.commands).toEqual([]);
    await ingest({ workerId: "site-1", seq: 3, commandResults: [{ id, status: "APPLIED", detail: "NS held for 300 s" }] });
    expect((await db.collection("signalCommands").doc(id).get()).data()).toMatchObject({ status: "APPLIED", detail: "NS held for 300 s" });
    expect((await db.collection("signalCommands").doc(old).get()).data().status).toBe("EXPIRED");
  });

  it("a confirmed emergency becomes one PENDING_ROUTE event, even when the uplink is retried (EV-01)", async () => {
    const e = { key: "CAM-001-N-17", cameraId: "CAM-001-N", intersectionId: "INT-001", approach: "N", laneId: "N1",
      label: "ambulance", confidence: 0.72, detectedAt: "2026-12-30T10:00:00.000Z" };
    const first = await ingest({ workerId: "site-1", bootId: "b1", seq: 1, emergencies: [e] });
    const retry = await ingest({ workerId: "site-1", bootId: "b1", seq: 2, emergencies: [e] });
    expect([first.body.emergenciesCreated, retry.body.emergenciesCreated]).toEqual([1, 0]);
    const docs = await db.collection("emergencyEvents").get();
    expect(docs.size).toBe(1);
    expect(docs.docs[0].data()).toMatchObject({ status: "PENDING_ROUTE", label: "ambulance", route: null, confirmedBy: null });
  });

  it("confirming a route writes the route and exactly one CORRIDOR command, delivered to the worker once (EV-01)", async () => {
    const store = firestoreStore(db);
    await db.collection("intersections").doc("INT-001").set({ name: "A", links: [{ to: "INT-002", phase: "EW" }] });
    await db.collection("intersections").doc("INT-002").set({ name: "B", links: [{ to: "INT-001", phase: "EW" }] });
    await db.collection("emergencyEvents").doc("ev1").set({ intersectionId: "INT-001", approach: "W", status: "PENDING_ROUTE" });
    const now = Date.now();
    const route = [{ intersectionId: "INT-001", phase: "EW" }, { intersectionId: "INT-002", phase: "EW" }];
    const command = { intersectionId: "INT-001", type: "CORRIDOR", status: "PENDING", createdBy: "op1",
      payload: { eventId: "ev1", route }, createdAtMs: now, validUntilMs: now + 60_000 };
    const id = await store.confirmEmergencyRoute("ev1", { route, uid: "op1", nowMs: now, command });
    expect(id).toBeTruthy();
    expect(await store.confirmEmergencyRoute("ev1", { route, uid: "op2", nowMs: now, command })).toBeNull();
    const ev = (await db.collection("emergencyEvents").doc("ev1").get()).data();
    expect(ev).toMatchObject({ status: "ROUTE_CONFIRMED", confirmedBy: "op1", commandId: id, route });
    const delivered = await ingest({ workerId: "site-1", seq: 1, intersectionIds: ["INT-001", "INT-002"] });
    expect(delivered.body.commands).toEqual([{ id, intersectionId: "INT-001", type: "CORRIDOR", payload: { eventId: "ev1", route }, createdBy: "op1" }]);
    expect((await ingest({ workerId: "site-1", seq: 2, intersectionIds: ["INT-001"] })).body.commands).toEqual([]);
  });

  it("corridor status moves ROUTE_CONFIRMED -> ACTIVE -> RELEASED and never overwrites a cancellation (EV-01)", async () => {
    const at = "2026-12-30T10:00:00.000Z";
    await db.collection("emergencyEvents").doc("evA").set({ status: "ROUTE_CONFIRMED" });
    await db.collection("emergencyEvents").doc("evC").set({ status: "CANCELLED" });
    await ingest({ workerId: "site-1", seq: 1, emergencyUpdates: [{ eventId: "evA", status: "ACTIVE", at }, { eventId: "evC", status: "RELEASED", at }] });
    await ingest({ workerId: "site-1", seq: 2, emergencyUpdates: [{ eventId: "evA", status: "RELEASED", at }] });
    expect((await db.collection("emergencyEvents").doc("evA").get()).data()).toMatchObject({ status: "RELEASED" });
    expect((await db.collection("emergencyEvents").doc("evA").get()).data().activatedAt).toBeTruthy();
    expect((await db.collection("emergencyEvents").doc("evC").get()).data().status).toBe("CANCELLED");
  });

  it("anomaly alerts: created once with the intersection name, upgraded in place, never downgraded (AD-01)", async () => {
    await db.collection("intersections").doc("INT-001").set({ name: "Akbar Chowk" });
    const a = { key: "k1", intersectionId: "INT-001", laneId: "N1", cameraId: "CAM-001-N", type: "CONGESTION", rule: "robust_z",
      severity: "MEDIUM", detectedAt: "2026-12-30T10:00:00.000Z", details: { z: 4.1 } };
    await ingest({ workerId: "site-1", bootId: "b1", seq: 1, anomalies: [a] });
    await ingest({ workerId: "site-1", bootId: "b1", seq: 2, anomalies: [{ ...a, severity: "HIGH", rule: "queue_growth", details: { queue: 7 } }] });
    const down = await ingest({ workerId: "site-1", bootId: "b1", seq: 3, anomalies: [{ ...a, severity: "LOW" }] });
    expect(down.body.anomaliesWritten).toBe(0);
    const docs = await db.collection("anomalyAlerts").get();
    expect(docs.size).toBe(1);
    expect(docs.docs[0].data()).toMatchObject({ intersectionName: "Akbar Chowk", severity: "HIGH", rule: "queue_growth",
      status: "ACTIVE", details: { z: 4.1, queue: 7 }, acknowledgedBy: null });
  });
});

// TID24 (AD-02): 10 active alerts; 5 acknowledged and 5 resolved in the alert centre. Every transition is persisted
// with who did it, another operator's listener sees each change, and a reload shows the right open alerts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { collection, getDocs, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { createApp } from "../src/app.js";
import { firestoreStore } from "../src/store.js";
import { firestoreTrafficStore } from "../src/trafficStore.js";
import { auth, client, createUser, db, resetEmulators } from "./emulator.js";

const TOKEN = "emulator-worker-token";
const OPEN = ["ACTIVE", "ACKNOWLEDGED"];
const app = createApp({ deps: { auth, store: firestoreStore(db), traffic: firestoreTrafficStore(db), workerToken: TOKEN } });
const ingest = (body) => request(app).post("/api/traffic/ingest").set("Authorization", `Bearer ${TOKEN}`).send(body);

let opA, opB, reporter, uidA;
beforeAll(async () => {
  await resetEmulators();
  await db.collection("intersections").doc("INT-001").set({ name: "Akbar Chowk" });
  const a = await createUser("operator01", "OPERATOR");
  const b = await createUser("operator02", "OPERATOR");
  const r = await createUser("reporter01", "REPORTER");
  uidA = a.uid;
  opA = client("tid24-a");
  opB = client("tid24-b");
  reporter = client("tid24-r");
  await Promise.all([opA.signIn(a.email), opB.signIn(b.email), reporter.signIn(r.email)]);
  const t = Date.now();
  const anomalies = Array.from({ length: 10 }, (_, i) => ({ key: `k${i}`, intersectionId: "INT-001", laneId: `N${i % 3 + 1}`,
    cameraId: "CAM-001-N", type: i % 2 ? "BREAKDOWN" : "CONGESTION", rule: i % 2 ? "stationary_vehicle" : "robust_z",
    severity: i % 2 ? "HIGH" : "MEDIUM", detectedAt: new Date(t - i * 1000).toISOString() }));
  expect((await ingest({ workerId: "site-1", bootId: "tid24", seq: 1, anomalies })).body.anomaliesWritten).toBe(10);
});
afterAll(async () => { await opA?.close(); await opB?.close(); await reporter?.close(); });

const openQuery = (c) => query(collection(c.db, "anomalyAlerts"), where("status", "in", OPEN), orderBy("detectedAt", "desc"), limit(100));
const act = async (c, id, action, body = {}) => request(app).post(`/api/anomalies/${id}/${action}`)
  .set("Authorization", `Bearer ${await c.token()}`).send(body);

describe("TID24 - acknowledge and resolve in the alert centre", () => {
  it("10/10 transitions persisted with acknowledgedBy / resolvedBy, seen live by another operator", async () => {
    const ids = (await getDocs(openQuery(opA))).docs.map((d) => d.id);
    expect(ids).toHaveLength(10);
    const latest = new Map();
    const delays = [];
    let expectChange = null;
    const unsub = onSnapshot(openQuery(opB), (s) => {
      const statuses = new Map(s.docs.map((d) => [d.id, d.data().status]));
      for (const id of ids) latest.set(id, statuses.get(id) ?? "CLOSED");
      if (expectChange && latest.get(expectChange.id) === expectChange.status) { delays.push(performance.now() - expectChange.t0); expectChange.done(); }
    });
    const change = async (id, status, fn) => {
      const shown = new Promise((done) => { expectChange = { id, status, t0: performance.now(), done }; });
      await fn();
      await shown;
    };

    for (const id of ids.slice(0, 5)) {
      await change(id, "ACKNOWLEDGED", async () => expect((await act(opA, id, "acknowledge")).status).toBe(200));
    }
    for (const id of ids.slice(5)) {
      await change(id, "CLOSED", async () => expect((await act(opA, id, "resolve", { note: "cleared on site" })).status).toBe(200));
    }
    unsub();
    console.log(`TID24 listener delay: mean ${Math.round(delays.reduce((s, x) => s + x, 0) / delays.length)} ms, max ${Math.round(Math.max(...delays))} ms`);
    expect(delays).toHaveLength(10);
    expect(Math.max(...delays)).toBeLessThanOrEqual(1000);

    const stored = Object.fromEntries((await db.collection("anomalyAlerts").get()).docs.map((d) => [d.id, d.data()]));
    for (const id of ids.slice(0, 5)) {
      expect(stored[id]).toMatchObject({ status: "ACKNOWLEDGED", acknowledgedBy: uidA, resolvedBy: null });
      expect(stored[id].acknowledgedAt).toBeTruthy();
    }
    for (const id of ids.slice(5)) {
      expect(stored[id]).toMatchObject({ status: "RESOLVED", resolvedBy: uidA, note: "cleared on site" });
      expect(stored[id].resolvedAt).toBeTruthy();
    }
    const audits = (await db.collection("auditLogs").get()).docs.map((d) => d.data().action);
    expect(audits.filter((a) => a === "ANOMALY_ACKNOWLEDGED")).toHaveLength(5);
    expect(audits.filter((a) => a === "ANOMALY_RESOLVED")).toHaveLength(5);
  });

  it("reload: the alert centre shows the 5 acknowledged alerts; repeated actions and REPORTER actions are refused", async () => {
    const open = (await getDocs(openQuery(reporter))).docs.map((d) => d.data());
    expect(open).toHaveLength(5);
    expect(open.every((a) => a.status === "ACKNOWLEDGED" && a.acknowledgedBy === uidA)).toBe(true);
    const ackd = (await getDocs(openQuery(opA))).docs[0].id;
    expect((await act(opA, ackd, "acknowledge")).status).toBe(409);
    expect((await act(reporter, ackd, "resolve")).status).toBe(403);
  });
});

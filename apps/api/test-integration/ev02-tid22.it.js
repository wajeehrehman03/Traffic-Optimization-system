// TID22 (EV-02): emergency events reach the dashboard listener within 1 s, from detection through route confirmation
// and corridor status, with location, route and status (PID2 / PID5 query).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { createApp } from "../src/app.js";
import { firestoreStore } from "../src/store.js";
import { firestoreTrafficStore } from "../src/trafficStore.js";
import { auth, client, createUser, db, resetEmulators } from "./emulator.js";

const TOKEN = "emulator-worker-token";
const OPEN_STATUSES = ["PENDING_ROUTE", "ROUTE_CONFIRMED", "ACTIVE"];
const app = createApp({ deps: { auth, store: firestoreStore(db), traffic: firestoreTrafficStore(db), workerToken: TOKEN } });
const ingest = (body) => request(app).post("/api/traffic/ingest").set("Authorization", `Bearer ${TOKEN}`).send(body);

let operator, dashboard, unsub;
const waiters = [];
const delays = { created: [], confirmed: [], active: [] };

beforeAll(async () => {
  await resetEmulators();
  await db.collection("intersections").doc("INT-001").set({ name: "Akbar Chowk", links: [{ to: "INT-002", phase: "EW" }] });
  await db.collection("intersections").doc("INT-002").set({ name: "Kalma Chowk", links: [{ to: "INT-001", phase: "EW" }] });
  const op = await createUser("operator01", "OPERATOR");
  const viewer = await createUser("reporter01", "REPORTER");
  operator = client("tid22-op");
  dashboard = client("tid22-dash");
  await operator.signIn(op.email);
  await dashboard.signIn(viewer.email);
  const q = query(collection(dashboard.db, "emergencyEvents"), where("status", "in", OPEN_STATUSES), orderBy("createdAt", "desc"), limit(20));
  unsub = onSnapshot(q, (s) => {
    const docs = s.docs.map((d) => ({ id: d.id, ...d.data() }));
    for (const w of [...waiters]) {
      const hit = docs.find(w.match);
      if (hit) { waiters.splice(waiters.indexOf(w), 1); w.resolve({ at: performance.now(), doc: hit }); }
    }
  });
});
afterAll(async () => { unsub?.(); await operator?.close(); await dashboard?.close(); });

const seen = (match) => new Promise((resolve) => waiters.push({ match, resolve }));

describe("TID22 - emergency alerts on the dashboard", () => {
  it("10 events: shown within 1 s of detection, route confirmation and corridor activation", async () => {
    for (let i = 1; i <= 10; i++) {
      const key = `CAM-001-W-${i}`;
      const created = seen((d) => d.id.endsWith(key) && d.status === "PENDING_ROUTE");
      let t0 = performance.now();
      await ingest({ workerId: "site-1", bootId: "tid22", seq: i, emergencies: [{ key, cameraId: "CAM-001-W", intersectionId: "INT-001",
        approach: "W", laneId: "W1", label: "ambulance", confidence: 0.71, detectedAt: new Date().toISOString() }] });
      const c = await created;
      delays.created.push(c.at - t0);
      expect(c.doc).toMatchObject({ intersectionId: "INT-001", approach: "W", label: "ambulance", route: null });

      const confirmed = seen((d) => d.id === c.doc.id && d.status === "ROUTE_CONFIRMED");
      t0 = performance.now();
      const res = await request(app).post(`/api/emergency/${c.doc.id}/route`).set("Authorization", `Bearer ${await operator.token()}`)
        .send({ route: ["INT-001", "INT-002"] });
      expect(res.status).toBe(200);
      const r = await confirmed;
      delays.confirmed.push(r.at - t0);
      expect(r.doc.route.map((x) => x.intersectionId)).toEqual(["INT-001", "INT-002"]);

      const active = seen((d) => d.id === c.doc.id && d.status === "ACTIVE");
      t0 = performance.now();
      await ingest({ workerId: "site-1", seq: 100 + i, emergencyUpdates: [{ eventId: c.doc.id, status: "ACTIVE", at: new Date().toISOString() }] });
      const a = await active;
      delays.active.push(a.at - t0);
      expect(a.doc.activatedAt).toBeTruthy();
    }
    const all = [...delays.created, ...delays.confirmed, ...delays.active];
    const stat = (xs) => `mean ${Math.round(xs.reduce((s, x) => s + x, 0) / xs.length)} ms, max ${Math.round(Math.max(...xs))} ms`;
    console.log(`TID22 created: ${stat(delays.created)}; route confirmed: ${stat(delays.confirmed)}; active: ${stat(delays.active)}`);
    expect(all).toHaveLength(30);
    expect(Math.max(...all)).toBeLessThanOrEqual(1000);
  });
});

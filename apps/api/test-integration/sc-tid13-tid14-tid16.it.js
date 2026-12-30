// TID13 (DM-02 detail data load), TID14 (SC-02 signal update delay) and TID16 (SC-04 every change audited)
// against the Auth and Firestore emulators with the real API, Admin SDK and Security Rules.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { collection, doc, getDoc, getDocs, onSnapshot, query, where } from "firebase/firestore";
import { createApp } from "../src/app.js";
import { firestoreStore } from "../src/store.js";
import { firestoreTrafficStore } from "../src/trafficStore.js";
import { auth, client, createUser, db, resetEmulators } from "./emulator.js";

const TOKEN = "emulator-worker-token";
const app = createApp({ deps: { auth, store: firestoreStore(db), traffic: firestoreTrafficStore(db), workerToken: TOKEN } });
const ingest = (body) => request(app).post("/api/traffic/ingest").set("Authorization", `Bearer ${TOKEN}`).send(body);
const ids = Array.from({ length: 20 }, (_, i) => `INT-${String(i + 1).padStart(3, "0")}`);

let operator;
let seq = 0;
const signal = (intersectionId, newPhase, source, reason) => ({
  intersectionId, seq: ++seq, ts: new Date().toISOString(), oldPhase: newPhase === "NS" ? "EW" : "NS", newPhase,
  source, reason, greenSec: 20, yellowSec: 3, allRedSec: 2,
});

beforeAll(async () => {
  await resetEmulators();
  const batch = db.batch();
  ids.forEach((id, i) => {
    batch.set(db.collection("intersections").doc(id), { name: `Intersection ${i + 1}`, location: { lat: 31.45 + i / 500, lng: 74.27 }, active: true, minGreenSec: 10, maxGreenSec: 60 });
    batch.set(db.collection("currentTrafficState").doc(id), { intersectionId: id, density: 0.5, lanes: { N1: { count: 4, density: 0.5, queue: 1, colour: "amber" } }, classCounts: { car: 4 } });
    batch.set(db.collection("cameras").doc(`CAM-${id.slice(4)}-N`), { intersectionId: id, approach: "N", rtspHost: "h/p", status: "ACTIVE" });
  });
  await batch.commit();
  const user = await createUser("operator01", "OPERATOR");
  operator = client("sc-tests");
  await operator.signIn(user.email);
});
afterAll(async () => operator?.close());

describe("TID13 - intersection detail view data loads in under 2 s", () => {
  it("opens each of 20 intersections: intersection, live state and cameras, through the rules", async () => {
    const times = [];
    for (const id of ids) {
      const t0 = performance.now();
      const [i, s, cams] = await Promise.all([
        getDoc(doc(operator.db, "intersections", id)),
        getDoc(doc(operator.db, "currentTrafficState", id)),
        getDocs(query(collection(operator.db, "cameras"), where("intersectionId", "==", id))),
      ]);
      times.push(performance.now() - t0);
      expect(i.exists() && s.exists() && cams.size === 1).toBe(true);
    }
    expect(Math.max(...times)).toBeLessThan(2000);
  });
});

describe("TID14 - signal state reaches the dashboard listener within 1 s", () => {
  it("50 phase changes posted by the worker each arrive within 1 s", async () => {
    const id = "INT-001";
    const delays = [];
    let pending = null;
    const unsub = onSnapshot(doc(operator.db, "currentTrafficState", id), (snap) => {
      const sig = snap.data()?.signal;
      if (pending && sig?.greenStart?.toMillis() === pending.tsMs) {
        delays.push(performance.now() - pending.sentAt);
        pending.resolve();
      }
    });
    for (let k = 0; k < 50; k++) {
      const e = signal(id, k % 2 ? "NS" : "EW", "FIXED_FALLBACK", "fixed-time plan");
      e.ts = new Date(Date.now() + k).toISOString();   // unique green start per change
      await new Promise((resolve) => {
        pending = { tsMs: Date.parse(e.ts), sentAt: performance.now(), resolve };
        ingest({ workerId: "site-1", bootId: "tid14", seq, signals: [e] }).then(() => {});   // supertest sends on then()
      });
    }
    unsub();
    expect(delays).toHaveLength(50);
    expect(Math.max(...delays)).toBeLessThanOrEqual(1000);
  });
});

describe("TID16 - every signal change is audited", () => {
  it("30 adaptive, 10 manual and 5 emergency changes give 45 signalEvents with source, reason and time", async () => {
    const id = "INT-002";
    const plan = [...Array(30).fill(["ADAPTIVE", "priority score"]), ...Array(10).fill(["MANUAL", "operator override"]),
      ...Array(5).fill(["EMERGENCY", "green corridor"])];
    const events = plan.map(([source, reason], k) => signal(id, k % 2 ? "NS" : "EW", source, reason));
    for (let k = 0; k < events.length; k += 20) {
      const res = await ingest({ workerId: "site-1", bootId: "tid16", seq: k + 1, signals: events.slice(k, k + 20) });
      expect(res.status).toBe(200);
    }
    const all = await getDocs(query(collection(operator.db, "signalEvents"), where("intersectionId", "==", id)));
    expect(all.size).toBe(45);
    for (const d of all.docs) expect(d.data()).toMatchObject({ source: expect.any(String), reason: expect.any(String), ts: expect.anything() });
    const count = async (source) => (await getDocs(query(collection(operator.db, "signalEvents"),
      where("intersectionId", "==", id), where("source", "==", source)))).size;
    expect([await count("ADAPTIVE"), await count("MANUAL"), await count("EMERGENCY")]).toEqual([30, 10, 5]);
  });
});

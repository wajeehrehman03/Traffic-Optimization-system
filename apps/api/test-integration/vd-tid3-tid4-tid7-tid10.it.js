// TID3, TID4 (VD-01 camera registration), TID7 (publishing and write budget) and TID10 (annotated preview)
// against the Auth and Firestore emulators with the real API, Admin SDK and Security Rules.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { doc, getDoc } from "firebase/firestore";
import { createApp } from "../src/app.js";
import { firestoreStore } from "../src/store.js";
import { firestoreTrafficStore } from "../src/trafficStore.js";
import { auth, client, createUser, db, resetEmulators } from "./emulator.js";

const TOKEN = "emulator-worker-token";
const app = createApp({ deps: { auth, store: firestoreStore(db), traffic: firestoreTrafficStore(db), workerToken: TOKEN } });
const ingest = (body) => request(app).post("/api/traffic/ingest").set("Authorization", `Bearer ${TOKEN}`).send(body);

let clients = [];
const signedIn = async (name, role) => {
  const user = await createUser(name, role);
  const c = client(name);
  clients.push(c);
  await c.signIn(user.email);
  return { ...user, client: c, token: await c.token() };
};

beforeEach(async () => {
  await resetEmulators();
  await db.collection("intersections").doc("INT-001").set({ name: "Akbar Chowk", location: { lat: 31.48, lng: 74.29 }, active: true });
});
afterEach(async () => { await Promise.all(clients.map((c) => c.close())); clients = []; });

describe("TID3 - camera with a valid RTSP URL is registered", () => {
  it("201, PENDING, no credentials stored, worker receives it and reports ACTIVE", async () => {
    const admin = await signedIn("admin01", "ADMIN");
    const res = await request(app).post("/api/admin/cameras").set("Authorization", `Bearer ${admin.token}`)
      .send({ intersectionId: "INT-001", approach: "N", rtspUrl: "rtsp://viewer:camPass1@10.0.5.21/stream1" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: "CAM-001-N", status: "PENDING", credentialsStripped: true });

    const stored = (await db.collection("cameras").doc("CAM-001-N").get()).data();
    expect(stored.rtspHost).toBe("10.0.5.21/stream1");
    expect(JSON.stringify(stored)).not.toMatch(/viewer|camPass1/);

    const cfg = await ingest({ workerId: "site-1", seq: 1, wantConfig: true });
    expect(cfg.body.cameras.map((c) => c.id)).toEqual(["CAM-001-N"]);
    await ingest({ workerId: "site-1", seq: 2, cameras: [{ id: "CAM-001-N", status: "ACTIVE", lastFrameAt: new Date().toISOString() }] });
    const seenByOperator = await signedIn("operator01", "OPERATOR");
    const viaRules = await getDoc(doc(seenByOperator.client.db, "cameras/CAM-001-N"));   // dashboard listener path
    expect(viaRules.data().status).toBe("ACTIVE");
  });
});

describe("TID4 - malformed RTSP URL is rejected", () => {
  it("400 'Invalid RTSP address' and no cameras document", async () => {
    const admin = await signedIn("admin01", "ADMIN");
    const res = await request(app).post("/api/admin/cameras").set("Authorization", `Bearer ${admin.token}`)
      .send({ intersectionId: "INT-001", approach: "N", rtspUrl: "http//camera-1" });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Invalid RTSP address");
    expect((await db.collection("cameras").get()).size).toBe(0);
  });
});

describe("TID7 - detections are published and logged within the write budget", () => {
  const lane = (density) => ({ count: Math.round(density * 8), weighted: density * 8, density, queue: 1, colour: "amber", meanSpeed: null, metric: false });
  const snapshot = (seq, minute) => ({ intersectionId: "INT-001", seq, windowEnd: `2026-12-30T10:${minute}:00.000Z`,
    lanes: { N1: { count: 9, avgDensity: 0.5, maxQueue: 3 }, E1: { count: 4, avgDensity: 0.3, maxQueue: 1 } },
    classCounts: { car: 10, motorcycle: 2, bus: 1 }, vehicles: 13 });

  it("two minutes of worker uplinks give one live document, one snapshot per window and hourly totals", async () => {
    // Worker cadence (Spark plan): state only when changed, at most every 5 s -> at most 24 in 2 min; snapshots at 60 s.
    let seq = 0;
    for (let i = 0; i < 24; i++) {
      const changed = i % 2 === 0;   // about half of the 5 s ticks carry a change
      const body = { workerId: "site-1", bootId: "run1", seq: ++seq };
      if (changed) body.state = { intersectionId: "INT-001", seq, lanes: { N1: lane(0.3 + i / 100), E1: lane(0.2) }, classCounts: { car: 5 } };
      if (i === 11) body.snapshots = [snapshot(1, "01")];
      if (i === 23) body.snapshots = [snapshot(2, "02")];
      if (body.state || body.snapshots) expect((await ingest(body)).status).toBe(200);
    }
    const collections = (await db.listCollections()).map((c) => c.id).sort();
    expect(collections).toEqual(["currentTrafficState", "hourlyAggregates", "intersections", "trafficSnapshots"]);
    expect((await db.collection("currentTrafficState").get()).size).toBe(1);        // overwritten in place
    expect((await db.collection("trafficSnapshots").get()).size).toBe(2);           // one per window, no per-frame docs
    const live = (await db.collection("currentTrafficState").doc("INT-001").get()).data();
    expect(live.seq).toBe(23);
    const hour = (await db.collection("hourlyAggregates").get()).docs[0].data();
    expect(hour).toMatchObject({ vehicles: 26, samples: 2, maxQueue: 3, classCounts: { car: 20, motorcycle: 4, bus: 2 } });
  });
});

describe("TID10 - annotated preview while an operator watches", () => {
  const frame = () => ({ cameraId: "CAM-001-N", jpeg: Buffer.from("fake-jpeg-bytes").toString("base64"), capturedAt: new Date().toISOString(), vehicles: 4 });

  beforeEach(async () => {
    await db.collection("cameras").doc("CAM-001-N").set({ intersectionId: "INT-001", approach: "N", rtspHost: "h/p", status: "ACTIVE", calibration: { status: "UNCALIBRATED" } });
  });

  it("frames are stored only while requested, readable by the operator, and stop when the viewer closes", async () => {
    const op = await signedIn("operator01", "OPERATOR");
    const asOp = (action) => request(app).post("/api/cameras/CAM-001-N/preview").set("Authorization", `Bearer ${op.token}`).send({ action });

    expect((await ingest({ workerId: "site-1", seq: 1, previews: [frame()] })).body.previewsWritten).toBe(0);   // nobody watching
    expect((await asOp("start")).status).toBe(200);
    const watched = await ingest({ workerId: "site-1", seq: 2, previews: [frame()] });
    expect(watched.body).toMatchObject({ previewsWritten: 1, previewCameras: ["CAM-001-N"] });

    const snap = await getDoc(doc(op.client.db, "cameraPreviews/CAM-001-N"));
    expect(snap.data()).toMatchObject({ vehicles: 4 });
    expect(Date.now() - snap.data().capturedAt.toMillis()).toBeLessThanOrEqual(4000);    // preview age <= 4 s

    await asOp("stop");
    const after = await ingest({ workerId: "site-1", seq: 3, previews: [frame()] });
    expect(after.body).toMatchObject({ previewsWritten: 0, previewCameras: [] });
  });

  it("REPORTER can neither request nor read previews", async () => {
    const rep = await signedIn("reporter01", "REPORTER");
    const res = await request(app).post("/api/cameras/CAM-001-N/preview").set("Authorization", `Bearer ${rep.token}`).send({ action: "start" });
    expect(res.status).toBe(403);
    await expect(getDoc(doc(rep.client.db, "cameraPreviews/CAM-001-N"))).rejects.toMatchObject({ code: "permission-denied" });
  });
});

// TID30 load test (NFR-02, KAN-88): replays 2-second summaries for 10 -> 50 intersections (4 cameras each) against a
// local API backed by the Firestore emulator, and measures API latency, errors and listener delay.
//   --mode intersection (default, as designed): the site worker merges its 4 cameras into one summary per
//                       intersection every 2 s (16 lanes) -> one live-state write per intersection
//   --mode camera:      every camera sends its own summary for the same intersection document (contention case)
// Production (Spark plan, 20k writes/day) cannot absorb this load, so the test runs on the emulator; numbers are
// laptop figures and an upper bound for the emulator, not for Firestore itself.
//
//   firebase emulators:exec --only firestore --project demo-tos-load "node apps/api/scripts/load-test.js --stage-s 60"
import { createServer } from "node:http";
import { performance } from "node:perf_hooks";

const STAGES = [10, 20, 30, 40, 50];
const CAMERAS = ["N", "E", "S", "W"];
const INTERVAL_MS = 2_000;
const TOKEN = "load-test-worker-token";

export function percentile(xs, p) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}

export function summary(intersectionId, cameras, seq, nowMs) {
  const density = Math.round((0.2 + ((seq * 7 + intersectionId.length) % 60) / 100) * 100) / 100;
  const lanes = Object.fromEntries(cameras.flatMap((cam) => [1, 2, 3, 4].map((k) => [`${cam}${k}`, { count: Math.round(density * 8), density, queue: 1 }])));
  return { workerId: `load-${intersectionId}-${cameras.join("")}`, bootId: "load", seq,
    state: { intersectionId, seq, lanes, classCounts: { car: 3, motorcycle: 2 }, capturedAt: new Date(nowMs).toISOString() } };
}

async function main() {
  const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
  const stageS = Number(arg("--stage-s", 60));
  const mode = arg("--mode", "intersection");
  const senders = mode === "camera" ? CAMERAS.map((c) => [c]) : [CAMERAS];   // per request: the cameras it covers
  process.env.FIREBASE_PROJECT_ID = process.env.GCLOUD_PROJECT || "demo-tos-load";
  const { adminDb } = await import("../src/firebase.js");
  const { firestoreStore } = await import("../src/store.js");
  const { firestoreTrafficStore } = await import("../src/trafficStore.js");
  const { createApp } = await import("../src/app.js");
  const db = adminDb();
  const app = createApp({ deps: { auth: {}, store: firestoreStore(db), traffic: firestoreTrafficStore(db), workerToken: TOKEN } });
  const server = createServer(app).listen(0);
  const url = `http://127.0.0.1:${server.address().port}/api/traffic/ingest`;

  // Listener delay: one dashboard-style listener on INT-001's live state; compare its capturedAt with arrival.
  const listenerDelays = [];
  const unsub = db.collection("currentTrafficState").doc("INT-001").onSnapshot((s) => {
    const at = s.data()?.capturedAt?.toMillis?.();
    if (at) listenerDelays.push(Date.now() - at);
  });

  const results = [];
  let seq = 0;
  for (const n of STAGES) {
    const ids = Array.from({ length: n }, (_, i) => `INT-${String(i + 1).padStart(3, "0")}`);
    const lat = [];
    let errors = 0;
    let sent = 0;
    listenerDelays.length = 0;
    const end = Date.now() + stageS * 1000;
    while (Date.now() < end) {
      const tick = Date.now();
      seq += 1;
      const jobs = ids.flatMap((id) => senders.map(async (cams) => {
        const t0 = performance.now();
        try {
          const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
            body: JSON.stringify(summary(id, cams, seq, Date.now())) });
          await res.text();
          if (!res.ok) errors += 1;
        } catch {
          errors += 1;
        }
        lat.push(performance.now() - t0);
        sent += 1;
      }));
      await Promise.all(jobs);
      await new Promise((r) => setTimeout(r, Math.max(0, INTERVAL_MS - (Date.now() - tick))));
    }
    const r = { mode, intersections: n, cameras: n * CAMERAS.length, requestsPerS: Math.round((sent / stageS) * 10) / 10, requests: sent, errors,
      p50: Math.round(percentile(lat, 50)), p95: Math.round(percentile(lat, 95)), max: Math.round(Math.max(...lat)),
      listenerP95: Math.round(percentile(listenerDelays, 95) ?? NaN) };
    results.push(r);
    console.log(JSON.stringify(r));
  }
  unsub();
  server.close();
  console.log("RESULTS", JSON.stringify(results));
  process.exit(0);
}

if (process.argv[1]?.endsWith("load-test.js")) await main();

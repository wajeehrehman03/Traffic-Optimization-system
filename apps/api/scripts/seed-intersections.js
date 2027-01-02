// Seeds the demonstration city into Firestore: 20 intersections in four Lahore areas, each with one camera.
// Safe to re-run (merge; existing cameras keep their status and RTSP host).
// Usage (emulator): FIRESTORE_EMULATOR_HOST=localhost:8080 node scripts/seed-intersections.js
// Coordinates are approximate and only used to place markers on the map. Cameras other than CAM-001-N (the real
// YOLOE worker) are demo cameras: their dashboard view plays a free stock clip (Mixkit licence) from `demoVideo`.
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../src/firebase.js";

export const INTERSECTIONS = [
  { id: "INT-001", area: "Johar Town", name: "Akbar Chowk", lat: 31.4804, lng: 74.2965 },
  { id: "INT-002", area: "Johar Town", name: "Doctors Hospital Chowk", lat: 31.4790, lng: 74.2804 },
  { id: "INT-003", area: "Johar Town", name: "Khokhar Chowk", lat: 31.4688, lng: 74.2747 },
  { id: "INT-004", area: "Johar Town", name: "Expo Centre Chowk", lat: 31.4622, lng: 74.2860 },
  { id: "INT-005", area: "Johar Town", name: "Shaukat Khanum Chowk", lat: 31.4562, lng: 74.2665 },
  { id: "INT-006", area: "Johar Town", name: "UMT Road / C-II Johar Town", lat: 31.4467, lng: 74.2683 },
  { id: "INT-007", area: "Gulberg", name: "Liberty Chowk", lat: 31.5106, lng: 74.3449 },
  { id: "INT-008", area: "Gulberg", name: "Hussain Chowk", lat: 31.5163, lng: 74.3483 },
  { id: "INT-009", area: "Gulberg", name: "Kalma Chowk", lat: 31.5040, lng: 74.3320 },
  { id: "INT-010", area: "Gulberg", name: "Firdous Market Chowk", lat: 31.5070, lng: 74.3510 },
  { id: "INT-011", area: "Gulberg", name: "Main Market Gulberg", lat: 31.5189, lng: 74.3410 },
  { id: "INT-012", area: "Model Town", name: "Model Town Mor", lat: 31.4870, lng: 74.3230 },
  { id: "INT-013", area: "Model Town", name: "Faisal Town Chowk", lat: 31.4790, lng: 74.3080 },
  { id: "INT-014", area: "Model Town", name: "Model Town Link Road", lat: 31.4760, lng: 74.3330 },
  { id: "INT-015", area: "Model Town", name: "Barkat Market Chowk", lat: 31.5020, lng: 74.3230 },
  { id: "INT-016", area: "DHA", name: "DHA Phase 3 Y-Block", lat: 31.4740, lng: 74.3810 },
  { id: "INT-017", area: "DHA", name: "Defence Mor", lat: 31.4930, lng: 74.3700 },
  { id: "INT-018", area: "DHA", name: "DHA Phase 5 Jalal Sons", lat: 31.4640, lng: 74.4070 },
  { id: "INT-019", area: "DHA", name: "Ghazi Chowk", lat: 31.4780, lng: 74.3960 },
  { id: "INT-020", area: "DHA", name: "Packages Mall Chowk", lat: 31.4720, lng: 74.3570 },
];

// Street- and pole-level South Asian junction clips (Pexels / Pixabay licences, docs/third-party-licences.md), stored in
// Amplify Storage with their precomputed detections (scripts/upload-demo-media.mjs) and played by demo cameras.
export const DEMO_VIDEOS = [
  "pexels-17814090-lahore", "pexels-35549732-karachi", "pexels-41334808-dhaka-rickshaws", "pixabay-153283-kolkata",
  "pixabay-8698-india-crossroads", "pixabay-84223-india-intersection", "pixabay-84224-autorickshaw",
].map((clip) => `demo/videos/${clip}-360.mp4`);

const APPROACHES = ["N", "E", "S", "W"];

// Links between neighbouring junctions: `phase` is the green needed here to drive towards `to`.
// The new areas are chains along their main roads (east-west); lengths are rough distances.
const chain = (ids, lengthM) => Object.fromEntries(ids.map((id, k) => [id, [
  ...(k > 0 ? [{ to: ids[k - 1], lengthM, phase: "EW" }] : []), ...(k < ids.length - 1 ? [{ to: ids[k + 1], lengthM, phase: "EW" }] : [])]]));
const LINKS = {
  ...chain(["INT-009", "INT-007", "INT-008", "INT-010"], 600),
  "INT-011": [{ to: "INT-008", lengthM: 500, phase: "NS" }],
  ...chain(["INT-013", "INT-012", "INT-014"], 900),
  "INT-015": [{ to: "INT-012", lengthM: 1200, phase: "NS" }],
  ...chain(["INT-020", "INT-016", "INT-019", "INT-018"], 1500),
  "INT-017": [{ to: "INT-016", lengthM: 1800, phase: "NS" }],
  "INT-001": [{ to: "INT-002", lengthM: 300, phase: "EW" }],
  "INT-002": [{ to: "INT-001", lengthM: 300, phase: "EW" }, { to: "INT-003", lengthM: 300, phase: "EW" }],
  "INT-003": [{ to: "INT-002", lengthM: 300, phase: "EW" }, { to: "INT-004", lengthM: 300, phase: "EW" },
    { to: "INT-005", lengthM: 450, phase: "NS" }],
  "INT-004": [{ to: "INT-003", lengthM: 300, phase: "EW" }, { to: "INT-006", lengthM: 500, phase: "NS" }],
  "INT-005": [{ to: "INT-003", lengthM: 450, phase: "NS" }],
  "INT-006": [{ to: "INT-004", lengthM: 500, phase: "NS" }],
};
const CORRIDORS = {
  "INT-001": [{ name: "Eastbound main road to Expo Centre (hospital route)", route: ["INT-001", "INT-002", "INT-003", "INT-004"] }],
  "INT-004": [{ name: "Westbound main road to Akbar Chowk", route: ["INT-004", "INT-003", "INT-002", "INT-001"] }],
  "INT-009": [{ name: "Main Boulevard Gulberg to Firdous Market", route: ["INT-009", "INT-007", "INT-008", "INT-010"] }],
  "INT-020": [{ name: "DHA main boulevard to Phase 5", route: ["INT-020", "INT-016", "INT-019", "INT-018"] }],
};

if (!process.argv[1]?.endsWith("seed-intersections.js")) {
  // imported (tests): data only
} else {
const db = adminDb();
const batch = db.batch();
const cameraIds = INTERSECTIONS.map((i) => `CAM-${i.id.slice(4)}-N`);
const existing = new Set((await db.getAll(...cameraIds.map((id) => db.collection("cameras").doc(id)))).filter((d) => d.exists).map((d) => d.id));
INTERSECTIONS.forEach((i, k) => {
  const id = cameraIds[k];
  const demoVideo = DEMO_VIDEOS[k % DEMO_VIDEOS.length];
  batch.set(db.collection("cameras").doc(id), existing.has(id) ? { demoVideo } : {
    intersectionId: i.id, approach: "N", name: `${i.name} (north approach)`, scheme: "demo", rtspHost: "demo-video",
    status: "PENDING", lastHeartbeat: null, calibration: { status: "UNCALIBRATED" }, demoVideo,
    createdAt: FieldValue.serverTimestamp(),
  }, { merge: true });
});
for (const i of INTERSECTIONS) {
  batch.set(db.collection("intersections").doc(i.id), {
    area: i.area,
    name: i.name,
    location: { lat: i.lat, lng: i.lng },
    approaches: APPROACHES,
    links: LINKS[i.id] || [],
    corridors: CORRIDORS[i.id] || [],
    active: true,
    minGreenSec: 10,
    maxGreenSec: 60,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
}
await batch.commit();
console.log(`Seeded ${INTERSECTIONS.length} intersections in ${new Set(INTERSECTIONS.map((i) => i.area)).size} areas and ${cameraIds.length} cameras (${existing.size} already existed)`);
}

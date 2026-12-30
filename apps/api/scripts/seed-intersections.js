// Seeds the demonstration intersections (Johar Town, Lahore) into Firestore. Safe to re-run (merge).
// Usage (emulator): FIRESTORE_EMULATOR_HOST=localhost:8080 node scripts/seed-intersections.js
// Coordinates are approximate and only used to place markers on the map.
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../src/firebase.js";

const INTERSECTIONS = [
  { id: "INT-001", name: "Akbar Chowk", lat: 31.4804, lng: 74.2965 },
  { id: "INT-002", name: "Doctors Hospital Chowk", lat: 31.4790, lng: 74.2804 },
  { id: "INT-003", name: "Khokhar Chowk", lat: 31.4688, lng: 74.2747 },
  { id: "INT-004", name: "Expo Centre Chowk", lat: 31.4622, lng: 74.2860 },
  { id: "INT-005", name: "Shaukat Khanum Chowk", lat: 31.4562, lng: 74.2665 },
  { id: "INT-006", name: "UMT Road / C-II Johar Town", lat: 31.4467, lng: 74.2683 },
];

const APPROACHES = ["N", "E", "S", "W"];

// Links between neighbouring junctions: `phase` is the green needed here to drive towards `to`.
const LINKS = {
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
};

const db = adminDb();
const batch = db.batch();
for (const i of INTERSECTIONS) {
  batch.set(db.collection("intersections").doc(i.id), {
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
console.log(`Seeded ${INTERSECTIONS.length} intersections`);

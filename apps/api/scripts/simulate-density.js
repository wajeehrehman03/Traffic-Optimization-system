// Writes simulated currentTrafficState documents every 5 s (only on change). Stop with Ctrl+C.
// Emulator only (about 4,000 writes an hour would exhaust the Spark quota); for demos on production use
// scripts/demo-feed.js, which goes through the real ingest API.
// Usage (emulator): FIRESTORE_EMULATOR_HOST=localhost:8080 node scripts/simulate-density.js
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../src/firebase.js";
import { shouldWrite, step } from "../src/sim/densityFeed.js";

const INTERVAL_MS = 5_000;
if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error("simulate-density is emulator-only: set FIRESTORE_EMULATOR_HOST (use scripts/demo-feed.js for production demos).");
  process.exit(1);
}
const db = adminDb();
const intersections = (await db.collection("intersections").where("active", "==", true).get())
  .docs.map((d) => ({ id: d.id, approaches: d.data().approaches || ["N", "E", "S", "W"] }));
if (!intersections.length) {
  console.error("No active intersections - run `npm run seed -w @tos/api` first.");
  process.exit(1);
}

const last = {};
let writes = 0;
async function tick() {
  const now = Date.now();
  const hour = Number(process.env.SIM_HOUR ?? new Date().getHours());
  const batch = db.batch();
  let changed = 0;
  for (const i of intersections) {
    const next = step(last[i.id]?.lanes, i.approaches, { hour });
    if (!shouldWrite(last[i.id], next, now)) continue;
    // mergeFields replaces only these fields: the signal state written by the signal service is kept.
    const data = { intersectionId: i.id, ...next, source: "simulated", updatedAt: FieldValue.serverTimestamp() };
    batch.set(db.collection("currentTrafficState").doc(i.id), data, { mergeFields: Object.keys(data) });
    last[i.id] = { ...next, writtenAt: now };
    changed += 1;
  }
  if (changed) await batch.commit();
  writes += changed;
  console.log(`${new Date().toISOString()} wrote ${changed}/${intersections.length} (total ${writes})`);
}

await tick();
setInterval(() => tick().catch((err) => console.error(err.message)), INTERVAL_MS);

// Writes simulated currentTrafficState documents every 5 s (only on change). Stop with Ctrl+C.
// Usage (emulator): FIRESTORE_EMULATOR_HOST=localhost:8080 node scripts/simulate-density.js
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../src/firebase.js";
import { shouldWrite, step } from "../src/sim/densityFeed.js";

const INTERVAL_MS = 5_000;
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
    batch.set(db.collection("currentTrafficState").doc(i.id), {
      intersectionId: i.id, ...next, source: "simulated", updatedAt: FieldValue.serverTimestamp(),
    });
    last[i.id] = { ...next, writtenAt: now };
    changed += 1;
  }
  if (changed) await batch.commit();
  writes += changed;
  console.log(`${new Date().toISOString()} wrote ${changed}/${intersections.length} (total ${writes})`);
}

await tick();
setInterval(() => tick().catch((err) => console.error(err.message)), INTERVAL_MS);

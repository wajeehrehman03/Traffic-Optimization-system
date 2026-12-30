// Seeds N days of 10-minute traffic snapshots for one intersection through the real ingest write path, so
// hourlyAggregates are built exactly as in operation (HR-01 demos and TID20). Deterministic for a given seed.
// Usage (emulator): FIRESTORE_EMULATOR_HOST=localhost:8080 node scripts/seed-history.js INT-001 7
import { adminDb } from "../src/firebase.js";
import { firestoreTrafficStore } from "../src/trafficStore.js";
import { baseline } from "../src/sim/densityFeed.js";

export function syntheticSnapshots(intersectionId, days, endMs = Date.now(), seed = 7) {
  let x = seed;
  const rand = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const step = 10 * 60 * 1000;
  const start = Math.floor((endMs - days * 86_400_000) / step) * step;
  const out = [];
  for (let t = start + step, seq = 1; t <= endMs; t += step, seq += 1) {
    const hourPk = new Date(t + 5 * 3_600_000).getUTCHours();
    const level = baseline(hourPk);
    const vehicles = Math.round(level * 60 * (0.8 + 0.4 * rand()));
    const car = Math.round(vehicles * 0.5);
    const motorcycle = Math.round(vehicles * 0.28);
    const autoRickshaw = Math.round(vehicles * 0.12);
    const bus = Math.round(vehicles * 0.05);
    const truck = vehicles - car - motorcycle - autoRickshaw - bus;
    out.push({
      intersectionId, seq, windowEnd: new Date(t).toISOString(), vehicles,
      lanes: { N1: { count: Math.round(vehicles / 2), avgDensity: Math.min(1, level + 0.1 * rand()), maxQueue: Math.round(level * 8) },
        E1: { count: vehicles - Math.round(vehicles / 2), avgDensity: Math.min(1, level * 0.8), maxQueue: Math.round(level * 5) } },
      classCounts: { car, motorcycle, autoRickshaw, bus, truck: Math.max(0, truck) },
    });
  }
  return out;
}

if (process.argv[1]?.endsWith("seed-history.js")) {
  const [intersectionId = "INT-001", days = "7"] = process.argv.slice(2);
  const traffic = firestoreTrafficStore(adminDb());
  const snaps = syntheticSnapshots(intersectionId, Number(days));
  for (const s of snaps) await traffic.applySnapshot(s, { workerId: "seed-history", bootId: "v1" });
  console.log(`Seeded ${snaps.length} snapshots (${days} days) for ${intersectionId}`);
}

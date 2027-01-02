// Demo history (KAN-165): synthetic but realistic past traffic for every demo-city intersection, written straight
// into hourlyAggregates (same document shape and IDs as the ingest path, one write per hour instead of one per
// snapshot) plus resolved anomaly alerts and released emergency events for the history pages. Everything is
// labelled demo-history (hourly: source, events: workerId). Only complete local days before today are written,
// so real measurements of today are never touched. Afterwards dailyAggregates are built by the real cron route.
//
//   node scripts/seed-demo-history.js --days 28 --days-other 14 [--dry-run] [--no-daily]
// Writes ~9k documents with the defaults (Spark free tier: 20k writes per day).
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Timestamp } from "firebase-admin/firestore";
import { localHour } from "../src/trafficStore.js";
import { DAY_MS, localDay } from "../src/aggregates.js";
import { INTERSECTIONS } from "./seed-intersections.js";
import { createRandom } from "./demo-feed.js";

const H = 3_600_000;
// Share of the daily peak per local hour (Lahore: morning and evening peaks, quiet nights).
const PROFILE = [0.12, 0.08, 0.06, 0.05, 0.06, 0.12, 0.3, 0.62, 0.95, 1, 0.82, 0.7, 0.72, 0.75, 0.7, 0.72, 0.8, 0.95, 1, 0.9, 0.7, 0.52, 0.35, 0.2];
const WEEKDAY = [0.7, 1, 1, 1, 1, 0.92, 0.82];      // Sunday .. Saturday
const CLASS_SHARE = { car: 0.5, motorcycle: 0.28, autoRickshaw: 0.12, bus: 0.05, truck: 0.05 };
const PEAK_PER_HOUR = 1400;

export function hourlyDoc(intersectionId, hourStartMs, rand) {
  const lh = localHour(hourStartMs);
  const factor = 0.75 + (Number(intersectionId.slice(4)) % 5) * 0.12;
  const level = PROFILE[lh.hour] * WEEKDAY[lh.weekday] * factor * (0.9 + 0.2 * rand());
  const vehicles = Math.round(level * PEAK_PER_HOUR);
  const meanDensity = Math.min(0.95, 0.05 + level * 0.75);
  return { id: `${intersectionId}_${lh.key}`, data: { intersectionId, hourStart: Timestamp.fromMillis(lh.hourStartMs), weekday: lh.weekday,
    hour: lh.hour, vehicles, classCounts: Object.fromEntries(Object.entries(CLASS_SHARE).map(([k, v]) => [k, Math.round(vehicles * v)])),
    sumDensity: Math.round(meanDensity * 12 * 1000) / 1000, samples: 12, maxQueue: Math.round(meanDensity * 10),
    source: "demo-history", expireAt: Timestamp.fromMillis(lh.hourStartMs + 730 * DAY_MS) } };
}

const TYPES = [["CONGESTION", "robust_z", "MEDIUM"], ["CONGESTION", "queue_growth", "HIGH"], ["BREAKDOWN", "stationary_vehicle", "HIGH"],
  ["ACCIDENT", "low_speed_persistence", "HIGH"], ["DATA_QUALITY", "no_frames", "MEDIUM"]];

export function historyEvents(fromMs, toMs, rand, alerts = 40) {
  const out = { anomalies: [], emergencies: [] };
  for (let n = 0; n < alerts; n++) {
    const i = INTERSECTIONS[Math.floor(rand() * INTERSECTIONS.length)];
    const [type, rule, severity] = TYPES[Math.floor(rand() * TYPES.length)];
    const at = fromMs + rand() * (toMs - fromMs);
    const ack = at + (2 + rand() * 6) * 60_000;
    const resolved = ack + (5 + rand() * 40) * 60_000;
    out.anomalies.push({ id: `demo-history_v1_a${n}`, data: { intersectionId: i.id, intersectionName: i.name, laneId: type === "DATA_QUALITY" ? null : "N1",
      cameraId: `CAM-${i.id.slice(4)}-N`, type, rule, severity, status: "RESOLVED", details: { demo: true },
      detectedAt: Timestamp.fromMillis(at), acknowledgedAt: Timestamp.fromMillis(ack), acknowledgedBy: "demo-operator",
      resolvedAt: Timestamp.fromMillis(resolved), resolvedBy: "demo-operator", note: "resolved during demo history", workerId: "demo-history",
      expireAt: Timestamp.fromMillis(at + 730 * DAY_MS) } });
  }
  const corridors = [["INT-001", "INT-002", "INT-003", "INT-004"], ["INT-009", "INT-007", "INT-008", "INT-010"], ["INT-020", "INT-016", "INT-019", "INT-018"]];
  for (let n = 0; n < 6; n++) {
    const route = corridors[n % corridors.length];
    const at = fromMs + rand() * (toMs - fromMs);
    out.emergencies.push({ id: `demo-history_v1_e${n}`, data: { cameraId: `CAM-${route[0].slice(4)}-N`, intersectionId: route[0], approach: "W", laneId: null,
      label: ["ambulance", "fire engine", "police vehicle"][n % 3], confidence: 0.7, status: "RELEASED",
      route: route.map((id) => ({ intersectionId: id, phase: "EW" })), confirmedBy: "demo-operator", createdAt: Timestamp.fromMillis(at),
      routeConfirmedAt: Timestamp.fromMillis(at + 25_000), activatedAt: Timestamp.fromMillis(at + 30_000), releasedAt: Timestamp.fromMillis(at + 150_000),
      workerId: "demo-history", expireAt: Timestamp.fromMillis(at + 730 * DAY_MS) } });
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (k, d) => (args.includes(k) ? Number(args[args.indexOf(k) + 1]) : d);
  const days = opt("--days", 28);
  const daysOther = opt("--days-other", 14);
  const dry = args.includes("--dry-run");
  const today = localDay(Date.now()).startMs;
  const rand = createRandom(20261231);
  const docs = [];
  for (const i of INTERSECTIONS) {
    const n = i.area === "Johar Town" ? days : daysOther;
    for (let t = today - n * DAY_MS; t < today; t += H) docs.push(["hourlyAggregates", hourlyDoc(i.id, t, rand)]);
  }
  const ev = historyEvents(today - Math.min(days, daysOther) * DAY_MS, today, rand);
  docs.push(...ev.anomalies.map((d) => ["anomalyAlerts", d]), ...ev.emergencies.map((d) => ["emergencyEvents", d]));
  console.log(`${docs.length} documents (${docs.length - ev.anomalies.length - ev.emergencies.length} hourly, ${ev.anomalies.length} alerts, ${ev.emergencies.length} emergencies)${dry ? " - dry run" : ""}`);
  if (dry) return;
  const { adminDb } = await import("../src/firebase.js");
  const db = adminDb();
  for (let k = 0; k < docs.length; k += 400) {
    const batch = db.batch();
    for (const [col, d] of docs.slice(k, k + 400)) batch.set(db.collection(col).doc(d.id), d.data);
    await batch.commit();
    process.stdout.write(`\rwritten ${Math.min(k + 400, docs.length)}/${docs.length}`);
  }
  console.log();
  if (args.includes("--no-daily")) return;
  const api = process.env.API_BASE_URL || "https://vci5btcqyvw7idvegkqpuk7jza0kcndy.lambda-url.ap-southeast-2.on.aws/api";
  const secret = (process.env.CRON_SECRET || readFileSync(join(homedir(), "tos-secrets", "cron_secret.txt"), "utf-8")).trim();
  for (let d = days; d >= 1; d--) {
    const date = new Date(today - d * DAY_MS + 5 * H).toISOString().slice(0, 10);
    const res = await fetch(`${api}/cron/daily-aggregates?date=${date}`, { headers: { Authorization: `Bearer ${secret}` } });
    process.stdout.write(`\rdaily aggregates ${date}: HTTP ${res.status}   `);
  }
  console.log("\ndone");
}

if (process.argv[1]?.endsWith("seed-demo-history.js")) await main();

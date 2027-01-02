// Demo feeder (KAN-165): sends realistic, clearly labelled demo traffic for intersections without a camera worker
// through the real ingest API, exactly as a worker would (workerId "demo-feed"). Per intersection:
//   - live state (4 lanes, density following the time-of-day profile + noise) when it changes or every 60 s,
//   - adaptive-looking signal phases (green 20-50 s from the waiting demand, 3 s yellow, 2 s all-red),
//   - a 5-minute traffic snapshot (feeds the hourly aggregates) and a camera heartbeat every 2 minutes.
// About 6 Firestore writes per intersection per minute: 20 intersections ~ 7k writes/hour (Spark: 20k/day).
//
//   node scripts/demo-feed.js --minutes 60 --skip INT-001 --skip-signals INT-002,INT-003,INT-004
//   node scripts/demo-feed.js --area Gulberg --dry-run
// --skip: intersections fed by a real worker. --skip-signals: signals driven by the worker's SUMO corridor.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { INTERSECTIONS } from "./seed-intersections.js";

export { LANES, PROFILES, STATE_HEARTBEAT_MS, SNAPSHOT_MS, CAMERA_HEARTBEAT_MS, createRandom, newIntersection, stepTraffic, stateFor,
  stateDue, stepSignal, snapshotFor, buildEnvelope } from "../src/sim/demoTraffic.js";
import { buildEnvelope, createRandom, newIntersection } from "../src/sim/demoTraffic.js";

function parseArgs(argv) {
  const a = { minutes: 60, skip: [], skipSignals: [], area: null, intersections: null, dryRun: false,
    api: process.env.API_BASE_URL || "https://vci5btcqyvw7idvegkqpuk7jza0kcndy.lambda-url.ap-southeast-2.on.aws/api", tokenFile: join(homedir(), "tos-secrets", "worker_token.txt"), tickMs: 5_000 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === "--minutes") a.minutes = Number(v());
    else if (k === "--skip") a.skip = v().split(",");
    else if (k === "--skip-signals") a.skipSignals = v().split(",");
    else if (k === "--area") a.area = v();
    else if (k === "--intersections") a.intersections = v().split(",");
    else if (k === "--api") a.api = v();
    else if (k === "--token-file") a.tokenFile = v();
    else if (k === "--dry-run") a.dryRun = true;
    else throw new Error(`unknown option ${k}`);
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const ids = INTERSECTIONS.filter((i) => (!a.area || i.area === a.area) && (!a.intersections || a.intersections.includes(i.id))
    && !a.skip.includes(i.id)).map((i) => i.id);
  const token = a.dryRun ? "" : (process.env.WORKER_TOKEN || readFileSync(a.tokenFile, "utf-8")).trim();
  const rand = createRandom(Date.now() % 100000);
  const bootId = `run-${Date.now().toString(36)}`;
  const start = Date.now();
  const its = ids.map((id) => newIntersection(id, start, rand));
  let seq = 0;
  const stats = { requests: 0, states: 0, signals: 0, snapshots: 0, errors: 0 };
  console.log(`demo-feed -> ${a.api} for ${ids.length} intersections (${ids.join(",")}), ${a.minutes} min${a.dryRun ? " (dry run)" : ""}`);
  while (Date.now() - start < a.minutes * 60_000) {
    const tickStart = Date.now();
    for (const it of its) {
      const body = buildEnvelope(it, { nowMs: Date.now(), seq: ++seq, bootId, rand, signals: !a.skipSignals.includes(it.id) });
      if (!body) continue;
      stats.states += body.state ? 1 : 0;
      stats.signals += body.signals?.length || 0;
      stats.snapshots += body.snapshots?.length || 0;
      stats.requests += 1;
      if (a.dryRun) continue;
      try {
        const res = await fetch(`${a.api}/traffic/ingest`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
        if (!res.ok) { stats.errors += 1; console.error(`${it.id}: HTTP ${res.status} ${(await res.text()).slice(0, 120)}`); }
      } catch (err) {
        stats.errors += 1;
        console.error(`${it.id}: ${err.message}`);
      }
    }
    if (seq % (its.length * 12) < its.length) {
      const writes = stats.states + stats.signals * 2 + stats.snapshots * 2;
      console.log(`${new Date().toISOString()} requests ${stats.requests}, ~${writes} Firestore writes, errors ${stats.errors}`);
    }
    await new Promise((r) => setTimeout(r, Math.max(0, a.tickMs - (Date.now() - tickStart))));
  }
  console.log("done", JSON.stringify(stats));
}

if (process.argv[1]?.endsWith("demo-feed.js")) await main();

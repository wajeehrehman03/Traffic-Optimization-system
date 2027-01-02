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
import { baseline } from "../src/sim/densityFeed.js";
import { INTERSECTIONS } from "./seed-intersections.js";

export const LANES = ["N1", "E1", "S1", "W1"];
const PHASE_LANES = { NS: ["N1", "S1"], EW: ["E1", "W1"] };
export const STATE_HEARTBEAT_MS = 60_000;     // map shows "no recent data" after 90 s (each update = 1 read per open tab)
export const SNAPSHOT_MS = 5 * 60_000;
export const CAMERA_HEARTBEAT_MS = 2 * 60_000;
const YELLOW_S = 3;
const ALL_RED_S = 2;
const CLASS_SHARE = { car: 0.5, motorcycle: 0.28, autoRickshaw: 0.12, bus: 0.05, truck: 0.05 };

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const pktHour = (ms) => new Date(ms + 5 * 3_600_000).getUTCHours();

export function createRandom(seed = 1) {
  let x = seed;
  return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
}

// Per-intersection traffic model. `factor` makes some junctions busier than others (stable per id).
export function newIntersection(id, nowMs, rand) {
  const factor = 0.75 + (Number(id.slice(4)) % 5) * 0.12;
  return { id, factor, lanes: Object.fromEntries(LANES.map((l) => [l, clamp(baseline(pktHour(nowMs)) * factor, 0.05, 0.95)])),
    phase: rand() < 0.5 ? "NS" : "EW", stage: "GREEN", stageEndsMs: nowMs, signalSeq: 0, lastState: null,
    lastStateMs: 0, lastSnapshotMs: nowMs - rand() * SNAPSHOT_MS, lastCameraMs: 0 };
}

// Advances the densities: drift towards the time-of-day level, red approaches build queues, green ones drain.
export function stepTraffic(it, nowMs, rand) {
  const target = clamp(baseline(pktHour(nowMs)) * it.factor, 0.05, 0.95);
  for (const lane of LANES) {
    const green = it.stage === "GREEN" && PHASE_LANES[it.phase].includes(lane);
    const pull = (target - it.lanes[lane]) * 0.15 + (green ? -0.04 : 0.03) + (rand() - 0.5) * 0.06;
    it.lanes[lane] = clamp(it.lanes[lane] + pull, 0.02, 0.98);
  }
}

export function stateFor(it, seq, nowMs) {
  const lanes = Object.fromEntries(LANES.map((l) => {
    const density = Math.round(it.lanes[l] * 100) / 100;
    const count = Math.round(density * 8);
    const red = !(it.stage === "GREEN" && PHASE_LANES[it.phase].includes(l));
    return [l, { count, density, queue: red ? count : Math.floor(count / 3) }];
  }));
  const vehicles = Object.values(lanes).reduce((s, l) => s + l.count, 0);
  const classCounts = Object.fromEntries(Object.entries(CLASS_SHARE).map(([k, v]) => [k, Math.round(vehicles * v)]));
  return { intersectionId: it.id, seq, lanes, classCounts, capturedAt: new Date(nowMs).toISOString() };
}

// True when the state moved enough to be worth a write, or the heartbeat keeps the map from going stale (90 s).
export function stateDue(it, state, nowMs) {
  if (!it.lastState || nowMs - it.lastStateMs >= STATE_HEARTBEAT_MS) return true;
  return LANES.some((l) => Math.abs(state.lanes[l].density - it.lastState.lanes[l].density) >= 0.12);
}

// Signal cycle; returns a PHASE_CHANGE event when a new green starts.
export function stepSignal(it, nowMs) {
  if (nowMs < it.stageEndsMs) return null;
  if (it.stage === "GREEN") { it.stage = "YELLOW"; it.stageEndsMs = nowMs + YELLOW_S * 1000; return null; }
  if (it.stage === "YELLOW") { it.stage = "ALL_RED"; it.stageEndsMs = nowMs + ALL_RED_S * 1000; return null; }
  const old = it.signalSeq ? it.phase : "NONE";
  it.phase = it.signalSeq ? (it.phase === "NS" ? "EW" : "NS") : it.phase;
  const demand = PHASE_LANES[it.phase].reduce((s, l) => s + it.lanes[l], 0) / 2;
  const greenSec = Math.round(clamp(20 + demand * 40, 20, 50));
  it.stage = "GREEN";
  it.stageEndsMs = nowMs + greenSec * 1000;
  it.signalSeq += 1;
  return { intersectionId: it.id, seq: it.signalSeq, ts: new Date(nowMs).toISOString(), type: "PHASE_CHANGE", oldPhase: old,
    newPhase: it.phase, source: "ADAPTIVE", reason: `demo feed: ${Math.round(demand * 100)}% average density on ${it.phase}`,
    greenSec, yellowSec: YELLOW_S, allRedSec: ALL_RED_S };
}

export function snapshotFor(it, seq, nowMs, rand) {
  const level = LANES.reduce((s, l) => s + it.lanes[l], 0) / LANES.length;
  const vehicles = Math.round(level * 300 * (0.85 + 0.3 * rand()));
  const classCounts = Object.fromEntries(Object.entries(CLASS_SHARE).map(([k, v]) => [k, Math.round(vehicles * v)]));
  const lanes = Object.fromEntries(LANES.map((l) => [l, { count: Math.round(vehicles / 4), avgDensity: Math.round(it.lanes[l] * 1000) / 1000,
    maxQueue: Math.round(it.lanes[l] * 8) }]));
  return { intersectionId: it.id, seq, windowEnd: new Date(nowMs).toISOString(), lanes, classCounts, vehicles };
}

// One ingest envelope per intersection per tick, or null when nothing is due.
export function buildEnvelope(it, { nowMs, seq, bootId, rand, signals = true }) {
  stepTraffic(it, nowMs, rand);
  const body = { workerId: "demo-feed", bootId, seq };
  const event = signals ? stepSignal(it, nowMs) : null;
  if (event) body.signals = [event];
  const state = stateFor(it, seq, nowMs);
  if (stateDue(it, state, nowMs)) {
    body.state = state;
    it.lastState = state;
    it.lastStateMs = nowMs;
  }
  if (nowMs - it.lastSnapshotMs >= SNAPSHOT_MS) {
    body.snapshots = [snapshotFor(it, seq, nowMs, rand)];
    it.lastSnapshotMs = nowMs;
  }
  if (nowMs - it.lastCameraMs >= CAMERA_HEARTBEAT_MS) {
    body.cameras = [{ id: `CAM-${it.id.slice(4)}-N`, status: "ACTIVE", lastFrameAt: new Date(nowMs).toISOString() }];
    it.lastCameraMs = nowMs;
  }
  return Object.keys(body).length > 3 ? body : null;
}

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

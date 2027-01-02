// Demo traffic model (KAN-165, moved here for the simulation engine KAN-196): per-intersection lane densities that
// follow the Lahore time-of-day profile (or a fixed profile), adaptive-looking signal phases, 5-minute snapshots and
// camera heartbeats, emitted as ingest envelopes - the same messages a camera worker sends.
import { baseline } from "./densityFeed.js";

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

// Traffic profiles of the simulation engine (KAN-196): `hour` pins the time-of-day level, `boost` scales demand.
export const PROFILES = {
  normal: { label: "Normal (time of day)", hour: null, boost: 1 },
  peak: { label: "Peak hour", hour: 18, boost: 0.9 },
  heavy: { label: "Heavy congestion", hour: 18, boost: 1.25 },
};
const levelAt = (it, nowMs) => {
  const p = PROFILES[it.profile] || PROFILES.normal;
  return clamp(baseline(p.hour ?? pktHour(nowMs)) * it.factor * p.boost * (it.blocked ? 1.5 : 1) * (it.dropped ? 0.3 : 1), 0.03, 0.97);
};

export function createRandom(seed = 1) {
  let x = seed;
  return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
}

// Per-intersection traffic model. `factor` makes some junctions busier than others (stable per id).
export function newIntersection(id, nowMs, rand, profile = "normal") {
  const factor = 0.75 + (Number(id.slice(4)) % 5) * 0.12;
  const it = { id, factor, profile };
  return { ...it, lanes: Object.fromEntries(LANES.map((l) => [l, levelAt(it, nowMs)])),
    phase: rand() < 0.5 ? "NS" : "EW", stage: "GREEN", stageEndsMs: nowMs, signalSeq: 0, lastState: null,
    lastStateMs: 0, lastSnapshotMs: nowMs - rand() * SNAPSHOT_MS, lastCameraMs: 0 };
}

// Advances the densities: drift towards the time-of-day level, red approaches build queues, green ones drain.
export function stepTraffic(it, nowMs, rand) {
  const target = levelAt(it, nowMs);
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

// Signal cycle; returns a PHASE_CHANGE event for the next green. The next green starts exactly when the current
// green plus 3 s yellow and 2 s all-red has ended; `lookaheadMs` lets a slow ticker (the simulation engine, 10 s)
// send it up to one tick early with that exact start time, so the dashboard never waits for it.
export function stepSignal(it, nowMs, lookaheadMs = 0) {
  const startAt = it.signalSeq ? it.stageEndsMs + (YELLOW_S + ALL_RED_S) * 1000 : it.stageEndsMs;
  if (nowMs + lookaheadMs < startAt) return null;
  const old = it.signalSeq ? it.phase : "NONE";
  it.phase = it.signalSeq ? (it.phase === "NS" ? "EW" : "NS") : it.phase;
  const demand = PHASE_LANES[it.phase].reduce((s, l) => s + it.lanes[l], 0) / 2;
  const greenSec = Math.round(clamp(20 + demand * 40, 20, 50));
  it.stage = "GREEN";
  it.stageEndsMs = startAt + greenSec * 1000;
  it.signalSeq += 1;
  return { intersectionId: it.id, seq: it.signalSeq, ts: new Date(startAt).toISOString(), type: "PHASE_CHANGE", oldPhase: old,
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
export function buildEnvelope(it, { nowMs, seq, bootId, rand, signals = true, workerId = "demo-feed", lookaheadMs = 0 }) {
  stepTraffic(it, nowMs, rand);
  const body = { workerId, bootId, seq };
  const event = signals ? stepSignal(it, nowMs, lookaheadMs) : null;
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

// Traffic simulation engine (KAN-196, DM-01) and emergency corridor demonstration (KAN-197, EV-01).
// Demo Mode runs the demo traffic model for every intersection and feeds the result through processIngest - the
// same path as a camera worker - labelled workerId "demo-sim", so the map, signals, alerts, reports and cameras all
// show one consistent picture. It also acts as the corridor executor for demo emergencies: it collects the CORRIDOR
// command an operator's route confirmation creates, runs the green corridor and releases it.
// The engine is driven by the scheduled simulator function (one run per minute, a tick every 10 s) and by the API
// (immediate tick after a control action); its whole state lives in the Simulation record "demo".
import { randomUUID } from "node:crypto";
import { processIngest } from "../ingestService.js";
import { PROFILES, buildEnvelope, createRandom, newIntersection } from "./demoTraffic.js";

export const SIM_ID = "demo";
export const WORKER_ID = "demo-sim";
export const TICK_MS = 10_000;
export const LOOKAHEAD_MS = 15_000;          // covers the pause between two scheduled simulator runs
export const MAX_MINUTES = 180;               // Demo Mode always switches itself off (bounded cost)
export const EFFECT_MS = 5 * 60_000;          // accident / camera failure last 5 minutes
export const CORRIDOR_MS = 45_000;            // a demo corridor holds the route green for 45 s
export const ORPHAN_MS = CORRIDOR_MS + 45_000;  // a demo corridor missing from the engine state this long is released
export const SCENARIOS = ["emergency", "accident", "camera_failure", "congestion", "stationary_vehicle", "wrong_way", "sudden_drop", "road_blockage"];

// Anomaly scenarios (KAN-186, AD-01): the alert the detector would raise, and the effect on the junction's traffic.
const ANOMALY_SCENARIOS = {
  accident: { effect: "accident", type: "ACCIDENT", rule: "stationary_vehicle", severity: "HIGH", lane: "E1", details: { stationaryS: 75, lanesBlocked: 1 } },
  congestion: { effect: "accident", type: "CONGESTION", rule: "robust_z", severity: "MEDIUM", lane: "N1", details: { z: 5.1, density: 0.9 } },
  stationary_vehicle: { effect: "accident", type: "STATIONARY_VEHICLE", rule: "stationary_vehicle", severity: "MEDIUM", lane: "S1", details: { stationaryS: 52, toStopLine: 18 } },
  road_blockage: { effect: "accident", type: "ROAD_BLOCKAGE", rule: "blockage", severity: "HIGH", lane: "W1", details: { lanesBlocked: 1, occupiedS: 120 } },
  wrong_way: { effect: null, type: "WRONG_WAY", rule: "wrong_way", severity: "HIGH", lane: "N1", details: { trackLengthM: 34, headingDeg: 178 } },
  sudden_drop: { effect: "drop", type: "SUDDEN_DROP", rule: "sudden_drop", severity: "MEDIUM", lane: "E1", details: { flowVsBaselinePct: 28 } },
};

const iso = (ms) => new Date(ms).toISOString();
const camFor = (intersectionId, approach = "N") => `CAM-${intersectionId.slice(4)}-${approach}`;

export const emptySimulation = () => ({ id: SIM_ID, status: "STOPPED", profile: "normal", startedAt: null, until: null, runId: null,
  seq: 0, updatedBy: null, state: { its: {}, effects: [], corridors: [] } });

// Control actions from the dashboard. Returns the new record or { error }.
export function control(sim, action, { profile, minutes, uid, nowMs }) {
  const s = { ...emptySimulation(), ...sim, state: { ...emptySimulation().state, ...(sim?.state || {}) } };
  if (profile !== undefined && !PROFILES[profile]) return { error: "invalid_profile" };
  switch (action) {
    case "start": {
      const m = Number(minutes ?? 60);
      if (!Number.isFinite(m) || m < 1 || m > MAX_MINUTES) return { error: "invalid_minutes" };
      return { ...s, status: "RUNNING", profile: profile || s.profile, startedAt: nowMs, until: nowMs + m * 60_000,
        runId: `sim-${nowMs.toString(36)}`, seq: 0, updatedBy: uid, state: { its: {}, effects: [], corridors: [] } };
    }
    case "pause":
      return s.status === "RUNNING" ? { ...s, status: "PAUSED", updatedBy: uid } : { error: "not_running" };
    case "resume":
      return s.status === "PAUSED" && s.until > nowMs ? { ...s, status: "RUNNING", updatedBy: uid } : { error: "not_paused" };
    case "stop":
      return { ...s, status: "STOPPED", updatedBy: uid };
    case "reset":
      return { ...emptySimulation(), profile: s.profile, updatedBy: uid };
    case "profile": {
      if (!profile) return { error: "invalid_profile" };
      const its = Object.fromEntries(Object.entries(s.state.its).map(([id, it]) => [id, { ...it, profile }]));
      return { ...s, profile, updatedBy: uid, state: { ...s.state, its } };
    }
    default:
      return { error: "invalid_action" };
  }
}

// One-off scenario: returns the updated record and the ingest envelope that starts it.
// An emergency may carry the detector's own label and confidence from a demo clip (KAN-207: raised from a confirmed
// detection on Camera monitoring); without them the scripted ambulance is used.
const EMERGENCY_LABELS = ["ambulance", "fire engine", "police vehicle"];
export function scenario(sim, type, { intersectionId, nowMs, run = randomUUID().slice(0, 8), label, confidence }) {
  if (sim?.status !== "RUNNING" && sim?.status !== "PAUSED") return { error: "simulation_not_running" };
  if (!SCENARIOS.includes(type)) return { error: "invalid_scenario" };
  if (!/^INT-\d{3}$/.test(intersectionId || "")) return { error: "invalid_intersection" };
  const at = iso(nowMs);
  const body = { workerId: WORKER_ID, bootId: sim.runId, seq: (sim.seq || 0) + 1 };
  const effects = [...(sim.state?.effects || [])];
  if (type === "emergency") {
    if (label !== undefined && !EMERGENCY_LABELS.includes(label)) return { error: "invalid_label" };
    if (confidence !== undefined && !(typeof confidence === "number" && confidence >= 0 && confidence <= 1)) return { error: "invalid_confidence" };
    body.emergencies = [{ key: `${run}-amb`, cameraId: camFor(intersectionId), intersectionId, approach: "W", laneId: "W1",
      label: label ?? "ambulance", confidence: confidence ?? 0.84, detectedAt: at }];
  } else if (ANOMALY_SCENARIOS[type]) {
    const a = ANOMALY_SCENARIOS[type];
    if (a.effect) effects.push({ type: a.effect, intersectionId, until: nowMs + EFFECT_MS });
    body.anomalies = [{ key: `${run}-${type}`, intersectionId, laneId: a.lane, cameraId: camFor(intersectionId), type: a.type, rule: a.rule,
      severity: a.severity, detectedAt: at, details: { ...a.details, demo: true } }];
  } else if (type === "camera_failure") {
    effects.push({ type, intersectionId, until: nowMs + EFFECT_MS });
    body.cameras = [{ id: camFor(intersectionId), status: "OFFLINE", lastFrameAt: at }];
    body.anomalies = [{ key: `${run}-cam`, intersectionId, cameraId: camFor(intersectionId), type: "DATA_QUALITY", rule: "no_frames",
      severity: "MEDIUM", detectedAt: at, details: { windowsWithoutFrames: 2, demo: true } }];
  }
  return { sim: { ...sim, seq: body.seq, state: { ...sim.state, effects } }, body };
}

// Cameras still marked OFFLINE by a camera_failure scenario when Demo Mode stops, resets, restarts or expires: the
// envelope that reports them ACTIVE again (KAN-201), or null.
export function cameraRecovery(sim, nowMs) {
  const ids = [...new Set((sim?.state?.effects || []).filter((e) => e.type === "camera_failure" && e.until > nowMs).map((e) => e.intersectionId))];
  if (!ids.length) return null;
  return { workerId: WORKER_ID, bootId: sim.runId, seq: (sim.seq || 0) + 1,
    cameras: ids.map((id) => ({ id: camFor(id), status: "ACTIVE", lastFrameAt: iso(nowMs) })) };
}

const activeEffect = (effects, type, id, nowMs) => effects.some((e) => e.type === type && e.intersectionId === id && e.until > nowMs);

// Advances the simulation by one tick at `nowMs`: traffic for every intersection, scenario effects, corridor
// start/release. Returns the updated record and counts.
export async function tick(sim, { traffic, intersectionIds, nowMs, rand = createRandom(nowMs % 100000) }) {
  if (sim?.status !== "RUNNING") return { sim, sent: 0 };
  if (sim.until && nowMs >= sim.until) {
    const recovery = cameraRecovery(sim, nowMs);
    if (recovery) await processIngest(traffic, recovery);
    return { sim: { ...sim, status: "STOPPED" }, sent: recovery ? 1 : 0, expired: true };
  }
  let seq = sim.seq || 0;
  const its = { ...(sim.state?.its || {}) };
  const effects = (sim.state?.effects || []).filter((e) => e.until > nowMs - 60_000);
  let corridors = [...(sim.state?.corridors || [])];
  const inCorridor = new Set(corridors.flatMap((c) => c.route.map((r) => r.intersectionId)));
  const send = (body) => processIngest(traffic, { workerId: WORKER_ID, bootId: sim.runId, ...body, seq: ++seq });
  let sent = 0;
  let recoveryCheckedMs = sim.state?.recoveryCheckedMs || 0;

  for (const id of intersectionIds) {
    const it = its[id] || newIntersection(id, nowMs, rand, sim.profile);
    it.profile = sim.profile;
    it.blocked = activeEffect(effects, "accident", id, nowMs);
    it.dropped = activeEffect(effects, "drop", id, nowMs);
    const failed = activeEffect(effects, "camera_failure", id, nowMs);
    const body = buildEnvelope(it, { nowMs, seq: seq + 1, bootId: sim.runId, rand, signals: !inCorridor.has(id), workerId: WORKER_ID, lookaheadMs: LOOKAHEAD_MS });
    its[id] = it;
    if (!body) continue;
    if (failed) { delete body.state; delete body.snapshots; delete body.cameras; }      // the camera is down: no data
    if (body.state || body.signals || body.snapshots || body.cameras) { await send(body); sent += 1; }
  }

  // Release finished corridors (EV-01: RELEASED, command APPLIED), then pick up newly confirmed routes.
  for (const c of corridors.filter((x) => nowMs >= x.releaseAt)) {
    await send({ emergencyUpdates: [{ eventId: c.eventId, status: "RELEASED", at: iso(nowMs), detail: "demo corridor completed" }],
      commandResults: [{ id: c.commandId, status: "APPLIED", detail: "demo corridor executed by the simulation engine" }] });
    sent += 1;
  }
  corridors = corridors.filter((x) => nowMs < x.releaseAt);
  // Recovery (KAN-208): a demo emergency that is ACTIVE or ROUTE_CONFIRMED but not in the engine state (its state
  // update was lost, e.g. overlapping runs during a deployment) would stay open forever; release it once it is
  // clearly overdue. Checked once per minute.
  if (traffic.openDemoEmergencies && Math.floor(nowMs / 60_000) !== Math.floor((sim.state?.recoveryCheckedMs || 0) / 60_000)) {
    const known = new Set(corridors.map((c) => c.eventId));
    const orphans = (await traffic.openDemoEmergencies(WORKER_ID)).filter((e) => !known.has(e.id)
      && nowMs - (e.activatedAt ?? e.routeConfirmedAt ?? nowMs) >= ORPHAN_MS);
    for (const e of orphans) {
      await send({ emergencyUpdates: [{ eventId: e.id, status: "RELEASED", at: iso(nowMs), detail: "demo corridor released by recovery (engine state was lost)" }],
        ...(e.commandId ? { commandResults: [{ id: e.commandId, status: "APPLIED", detail: "demo corridor released by recovery" }] } : {}) });
      sent += 1;
    }
    recoveryCheckedMs = nowMs;
  }
  const { commands = [] } = await send({ intersectionIds });
  // Operator overrides and releases (DM-03) on simulated junctions are executed like a worker would.
  for (const cmd of commands.filter((x) => x.type === "OVERRIDE" || x.type === "RELEASE")) {
    const it = its[cmd.intersectionId];
    const body = { commandResults: [{ id: cmd.id, status: it ? "APPLIED" : "FAILED", detail: it ? "applied by the simulation engine" : "intersection not simulated" }] };
    if (it && cmd.type === "OVERRIDE") {
      it.signalSeq = (it.signalSeq || 0) + 1;
      const oldPhase = it.phase;
      Object.assign(it, { phase: cmd.payload.phase, stage: "GREEN", stageEndsMs: nowMs + cmd.payload.durationSec * 1000 });
      body.signals = [{ intersectionId: it.id, seq: it.signalSeq, ts: iso(nowMs), type: "PHASE_CHANGE", oldPhase, newPhase: it.phase, source: "MANUAL",
        reason: cmd.payload.reason || "operator override", greenSec: cmd.payload.durationSec, yellowSec: 3, allRedSec: 2,
        actorUid: cmd.createdBy || null, commandId: cmd.id }];
    } else if (it) {
      it.stageEndsMs = nowMs;                                   // release: the adaptive cycle takes over on the next tick
    }
    await send(body);
    sent += 1;
  }
  for (const cmd of commands.filter((x) => x.type === "CORRIDOR" && x.payload?.route?.length)) {
    const route = cmd.payload.route;
    const signals = route.map((r) => {
      const it = its[r.intersectionId];
      if (it) { it.signalSeq = (it.signalSeq || 0) + 1; it.phase = r.phase; it.stage = "GREEN"; it.stageEndsMs = nowMs + CORRIDOR_MS; }
      return { intersectionId: r.intersectionId, seq: it?.signalSeq || 1, ts: iso(nowMs), type: "PHASE_CHANGE", oldPhase: "NONE", newPhase: r.phase,
        source: "EMERGENCY", reason: `emergency corridor for event ${cmd.payload.eventId}`, greenSec: CORRIDOR_MS / 1000, yellowSec: 3, allRedSec: 2 };
    });
    await send({ signals, emergencyUpdates: [{ eventId: cmd.payload.eventId, status: "ACTIVE", at: iso(nowMs), detail: "demo corridor started" }] });
    corridors.push({ eventId: cmd.payload.eventId, commandId: cmd.id, route, releaseAt: nowMs + CORRIDOR_MS });
    sent += 1;
  }
  return { sim: { ...sim, seq, state: { its, effects, corridors, recoveryCheckedMs } }, sent };
}

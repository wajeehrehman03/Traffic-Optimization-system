// POST /api/traffic/ingest - summaries from the inference worker (S2-6). Authenticated with the worker token,
// not a Firebase user; the worker holds no Firebase credentials.
import { timingSafeEqual } from "node:crypto";
import { Router } from "express";

const ID = /^[\w-]{1,64}$/;
const INTERSECTION = /^INT-\d{3}$/;
const CAMERA = /^CAM-\d{3}-[NESW]$/;
const LANE = /^[A-Z]\d{1,2}$/;
const CAMERA_STATUS = ["ACTIVE", "OFFLINE", "UNCALIBRATED"];
const PHASE = /^(NS|EW|NONE)$/;
const SIGNAL_SOURCES = ["ADAPTIVE", "MANUAL", "EMERGENCY", "FIXED_FALLBACK"];
const SIGNAL_TYPES = ["PHASE_CHANGE", "EXTEND", "MODE_CHANGE"];
const COMMAND_STATUS = ["APPLIED", "FAILED"];
const EMERGENCY_LABELS = ["ambulance", "fire engine", "police vehicle"];
const ANOMALY_TYPES = ["CONGESTION", "BREAKDOWN", "ACCIDENT", "DATA_QUALITY"];
const SEVERITIES = ["LOW", "MEDIUM", "HIGH"];
const num = (v, max = 1e6) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_PREVIEW_CHARS = 300_000; // ~220 KB JPEG; well under the 1 MiB Firestore document limit
const isoDate = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));

export function requireWorker(token = process.env.WORKER_TOKEN) {
  return (req, res, next) => {
    if (!token) return res.status(503).json({ error: "worker_token_not_configured" });
    const m = /^Bearer\s+(\S+)$/i.exec(req.get("authorization") || "");
    const given = Buffer.from(m ? m[1] : "");
    const expected = Buffer.from(token);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return res.status(401).json({ error: "invalid_worker_token" });
    }
    return next();
  };
}

function lanesValid(lanes, snapshot) {
  if (!lanes || typeof lanes !== "object" || Array.isArray(lanes)) return false;
  const entries = Object.entries(lanes);
  return entries.length > 0 && entries.length <= 16 && entries.every(([id, l]) => LANE.test(id) && l && (snapshot
    ? num(l.count) && num(l.avgDensity, 1) && num(l.maxQueue)
    : num(l.count) && num(l.density, 1) && num(l.queue)));
}

const classesValid = (c) => c === undefined || (c && typeof c === "object" &&
  Object.keys(c).length <= 16 && Object.entries(c).every(([k, v]) => /^[a-zA-Z]{1,32}$/.test(k) && num(v)));

export function validatePayload(b) {
  if (!b || !ID.test(b.workerId || "") || !Number.isInteger(b.seq) || b.seq < 1) return "invalid_envelope";
  if (b.bootId !== undefined && !ID.test(b.bootId)) return "invalid_envelope";
  if (b.state) {
    const s = b.state;
    if (!INTERSECTION.test(s.intersectionId || "") || !Number.isInteger(s.seq) || !lanesValid(s.lanes, false)
      || !classesValid(s.classCounts) || (s.capturedAt !== undefined && !isoDate(s.capturedAt))) return "invalid_state";
  }
  if (b.snapshots !== undefined) {
    if (!Array.isArray(b.snapshots) || b.snapshots.length > 12) return "invalid_snapshots";
    for (const s of b.snapshots) {
      if (!INTERSECTION.test(s?.intersectionId || "") || !Number.isInteger(s.seq) || !isoDate(s.windowEnd)
        || !lanesValid(s.lanes, true) || !classesValid(s.classCounts) || !num(s.vehicles ?? 0)) return "invalid_snapshots";
    }
  }
  if (b.cameras !== undefined) {
    if (!Array.isArray(b.cameras) || b.cameras.length > 16) return "invalid_cameras";
    for (const c of b.cameras) {
      if (!CAMERA.test(c?.id || "") || !CAMERA_STATUS.includes(c.status)
        || (c.lastFrameAt != null && !isoDate(c.lastFrameAt))) return "invalid_cameras";
    }
  }
  if (b.intersectionIds !== undefined && (!Array.isArray(b.intersectionIds) || b.intersectionIds.length > 10
    || !b.intersectionIds.every((i) => INTERSECTION.test(i)))) return "invalid_envelope";
  if (b.commandResults !== undefined) {
    if (!Array.isArray(b.commandResults) || b.commandResults.length > 20) return "invalid_command_results";
    for (const c of b.commandResults) {
      if (!ID.test(c?.id || "") || !COMMAND_STATUS.includes(c.status)
        || (c.detail !== undefined && (typeof c.detail !== "string" || c.detail.length > 200))) return "invalid_command_results";
    }
  }
  if (b.emergencies !== undefined) {
    if (!Array.isArray(b.emergencies) || b.emergencies.length > 10) return "invalid_emergencies";
    for (const e of b.emergencies) {
      if (!ID.test(e?.key || "") || !CAMERA.test(e.cameraId || "") || !INTERSECTION.test(e.intersectionId || "")
        || !/^[NESW]$/.test(e.approach || "") || (e.laneId != null && !LANE.test(e.laneId))
        || !EMERGENCY_LABELS.includes(e.label) || !num(e.confidence, 1) || !isoDate(e.detectedAt)) return "invalid_emergencies";
    }
  }
  if (b.anomalies !== undefined) {
    if (!Array.isArray(b.anomalies) || b.anomalies.length > 20) return "invalid_anomalies";
    for (const a of b.anomalies) {
      if (!ID.test(a?.key || "") || !INTERSECTION.test(a.intersectionId || "") || (a.laneId != null && !LANE.test(a.laneId))
        || (a.cameraId != null && !CAMERA.test(a.cameraId)) || !ANOMALY_TYPES.includes(a.type) || !SEVERITIES.includes(a.severity)
        || typeof a.rule !== "string" || a.rule.length > 40 || !isoDate(a.detectedAt)
        || (a.details !== undefined && (typeof a.details !== "object" || JSON.stringify(a.details).length > 500))) return "invalid_anomalies";
    }
  }
  if (b.emergencyUpdates !== undefined) {
    if (!Array.isArray(b.emergencyUpdates) || b.emergencyUpdates.length > 10) return "invalid_emergency_updates";
    for (const u of b.emergencyUpdates) {
      if (!ID.test(u?.eventId || "") || !["ACTIVE", "RELEASED"].includes(u.status) || !isoDate(u.at)
        || (u.detail != null && (typeof u.detail !== "string" || u.detail.length > 200))) return "invalid_emergency_updates";
    }
  }
  if (b.signals !== undefined) {
    if (!Array.isArray(b.signals) || b.signals.length > 20) return "invalid_signals";
    for (const e of b.signals) {
      if (!INTERSECTION.test(e?.intersectionId || "") || !Number.isInteger(e.seq) || e.seq < 1 || !isoDate(e.ts)
        || !PHASE.test(e.oldPhase || "") || !PHASE.test(e.newPhase || "") || e.newPhase === "NONE"
        || !SIGNAL_SOURCES.includes(e.source) || typeof e.reason !== "string" || e.reason.length > 200
        || !num(e.greenSec, 600) || !num(e.yellowSec, 10) || !num(e.allRedSec, 10)
        || (e.type !== undefined && !SIGNAL_TYPES.includes(e.type))) return "invalid_signals";
    }
  }
  if (b.previews !== undefined) {
    if (!Array.isArray(b.previews) || b.previews.length > 4) return "invalid_previews";
    for (const p of b.previews) {
      if (!CAMERA.test(p?.cameraId || "") || typeof p.jpeg !== "string" || p.jpeg.length > MAX_PREVIEW_CHARS
        || !BASE64.test(p.jpeg) || !isoDate(p.capturedAt) || !num(p.vehicles ?? 0, 1000)) return "invalid_previews";
    }
  }
  return null;
}

export function ingestRouter({ traffic, workerToken }) {
  const r = Router();
  r.post("/ingest", requireWorker(workerToken), async (req, res) => {
    const b = req.body;
    const error = validatePayload(b);
    if (error) return res.status(400).json({ error });
    const meta = { workerId: b.workerId, bootId: b.bootId || "default" };

    const result = { ok: true, seq: b.seq, stateDuplicate: false, snapshotsApplied: 0, unknownCameras: [],
      previewsWritten: 0, signalsApplied: 0, emergenciesCreated: 0, anomaliesWritten: 0, commands: [] };
    // Signal changes first: they drive the live countdown (SC-02) and the audit log (SC-04).
    for (const e of b.signals || []) {
      const applied = e.type === "EXTEND" ? await traffic.extendGreen(e)
        : e.type === "MODE_CHANGE" ? await traffic.applyModeChange(e, meta) : await traffic.applySignal(e, meta);
      if (!applied.duplicate) result.signalsApplied += 1;
    }
    for (const e of b.emergencies || []) {
      if (!(await traffic.createEmergency(e, meta)).duplicate) result.emergenciesCreated += 1;
    }
    for (const a of b.anomalies || []) {
      if ((await traffic.upsertAnomaly(a, meta)).written) result.anomaliesWritten += 1;
    }
    for (const u of b.emergencyUpdates || []) await traffic.updateEmergencyStatus(u);
    for (const c of b.commandResults || []) await traffic.recordCommandResult(c);
    result.commands = await traffic.takeCommands(b.intersectionIds);
    if (b.state) result.stateDuplicate = (await traffic.applyState(b.state, meta)).duplicate;
    for (const s of b.snapshots || []) {
      if (!(await traffic.applySnapshot(s, meta)).duplicate) result.snapshotsApplied += 1;
    }
    for (const c of b.cameras || []) {
      if (!(await traffic.updateCameraStatus(c))) result.unknownCameras.push(c.id);
    }
    // Preview frames are written only for cameras someone is currently watching (VD-04).
    const watched = await traffic.previewCameras();
    for (const p of b.previews || []) {
      if (watched.includes(p.cameraId)) {
        await traffic.writePreview(p);
        result.previewsWritten += 1;
      }
    }
    result.previewCameras = watched;
    if (b.wantConfig) {
      result.cameras = await traffic.listCameras();
      result.intersections = await traffic.listIntersectionLimits();
      result.settings = await traffic.getSettings();
    }
    return res.json(result);
  });
  return r;
}

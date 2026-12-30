// POST /api/traffic/ingest - summaries from the inference worker (S2-6). Authenticated with the worker token,
// not a Firebase user; the worker holds no Firebase credentials.
import { timingSafeEqual } from "node:crypto";
import { Router } from "express";

const ID = /^[\w-]{1,64}$/;
const INTERSECTION = /^INT-\d{3}$/;
const CAMERA = /^CAM-\d{3}-[NESW]$/;
const LANE = /^[A-Z]\d{1,2}$/;
const CAMERA_STATUS = ["ACTIVE", "OFFLINE", "UNCALIBRATED"];
const num = (v, max = 1e6) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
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
  return null;
}

export function ingestRouter({ traffic, workerToken }) {
  const r = Router();
  r.post("/ingest", requireWorker(workerToken), async (req, res) => {
    const b = req.body;
    const error = validatePayload(b);
    if (error) return res.status(400).json({ error });
    const meta = { workerId: b.workerId, bootId: b.bootId || "default" };

    const result = { ok: true, seq: b.seq, stateDuplicate: false, snapshotsApplied: 0, unknownCameras: [], commands: [] };
    if (b.state) result.stateDuplicate = (await traffic.applyState(b.state, meta)).duplicate;
    for (const s of b.snapshots || []) {
      if (!(await traffic.applySnapshot(s, meta)).duplicate) result.snapshotsApplied += 1;
    }
    for (const c of b.cameras || []) {
      if (!(await traffic.updateCameraStatus(c))) result.unknownCameras.push(c.id);
    }
    if (b.wantConfig) result.cameras = await traffic.listCameras();
    return res.json(result);
  });
  return r;
}

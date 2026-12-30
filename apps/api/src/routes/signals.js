// /api/signals/:intersectionId/override and /release - manual override with auto-release (DM-03, PID4).
// The command is stored in signalCommands and delivered to the worker with its next uplink response; the worker
// ends the current green through the normal clearance, holds the requested phase and releases it on time.
import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";

export const OVERRIDE_LIMITS = { minSec: 60, maxSec: 1800, defaultSec: 300 };
export const DELIVERY_WINDOW_MS = 60_000;   // a command the worker has not picked up within 60 s expires
const INTERSECTION = /^INT-\d{3}$/;

export function signalsRouter({ auth, store }) {
  const r = Router();
  r.use(requireAuth(auth, { checkRevoked: true }), requireRole("ADMIN", "OPERATOR"));

  const command = async (req, res, type, payload) => {
    const { intersectionId } = req.params;
    if (!INTERSECTION.test(intersectionId) || !(await store.getIntersection(intersectionId))) {
      return res.status(404).json({ error: "intersection_not_found" });
    }
    const now = Date.now();
    const id = await store.createCommand({ intersectionId, type, payload, status: "PENDING", createdBy: req.user.uid,
      createdAtMs: now, validUntilMs: now + DELIVERY_WINDOW_MS });
    await store.addAudit({ actorUid: req.user.uid, actorRole: req.user.role, action: `MANUAL_${type}_REQUESTED`,
      target: `intersections/${intersectionId}`, details: { commandId: id, ...payload } });
    return res.status(202).json({ commandId: id, intersectionId, type, payload, status: "PENDING" });
  };

  r.post("/:intersectionId/override", async (req, res) => {
    const { phase, durationSec = OVERRIDE_LIMITS.defaultSec, reason = "" } = req.body || {};
    if (!["NS", "EW"].includes(phase)) return res.status(400).json({ error: "invalid_phase" });
    if (!Number.isInteger(durationSec) || durationSec < OVERRIDE_LIMITS.minSec || durationSec > OVERRIDE_LIMITS.maxSec) {
      return res.status(400).json({ error: "invalid_duration" });
    }
    if (typeof reason !== "string" || reason.length > 200) return res.status(400).json({ error: "invalid_reason" });
    return command(req, res, "OVERRIDE", { phase, durationSec, reason: reason.trim() || "operator override" });
  });

  r.post("/:intersectionId/release", async (req, res) => command(req, res, "RELEASE", { reason: "released by operator" }));

  return r;
}

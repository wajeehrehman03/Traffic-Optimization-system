// /api/admin/intersections - per-intersection green-time limits (SC-03).
import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";

export const GREEN_BOUNDS = { min: 5, max: 180 };   // seconds; the controller never goes outside the stored limits

export function validateGreenLimits({ minGreenSec, maxGreenSec } = {}) {
  if (!Number.isInteger(minGreenSec) || !Number.isInteger(maxGreenSec)) return "not_integers";
  if (minGreenSec < GREEN_BOUNDS.min || maxGreenSec > GREEN_BOUNDS.max) return "out_of_bounds";
  if (minGreenSec >= maxGreenSec) return "min_not_below_max";
  return null;
}

export function adminIntersectionsRouter({ auth, store }) {
  const r = Router();
  r.use(requireAuth(auth, { checkRevoked: true }), requireRole("ADMIN"));

  r.patch("/:id/green-limits", async (req, res) => {
    const error = validateGreenLimits(req.body);
    if (error) return res.status(400).json({ error });
    const current = await store.getIntersection(req.params.id);
    if (!current) return res.status(404).json({ error: "not_found" });
    const { minGreenSec, maxGreenSec } = req.body;
    await store.updateIntersection(req.params.id, { minGreenSec, maxGreenSec });
    await store.addAudit({ actorUid: req.user.uid, actorRole: req.user.role, action: "GREEN_LIMITS_CHANGED",
      target: `intersections/${req.params.id}`,
      details: { from: { minGreenSec: current.minGreenSec ?? 10, maxGreenSec: current.maxGreenSec ?? 60 }, to: { minGreenSec, maxGreenSec } } });
    return res.json({ id: req.params.id, minGreenSec, maxGreenSec });
  });

  return r;
}

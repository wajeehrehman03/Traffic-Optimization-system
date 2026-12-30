// /api/admin/settings - system settings (settings/system): emergency confirmation threshold (EV-03, PID8).
import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";

export const SETTINGS_DEFAULTS = { emergencyThreshold: 0.5, emergencyFrames: 3 };
export const SETTINGS_BOUNDS = { emergencyThreshold: [0.3, 0.95], emergencyFrames: [1, 10] };

export function validateSettings(body = {}) {
  const keys = Object.keys(body);
  if (!keys.length || keys.some((k) => !(k in SETTINGS_BOUNDS))) return "unknown_setting";
  const { emergencyThreshold: t, emergencyFrames: f } = body;
  const [tMin, tMax] = SETTINGS_BOUNDS.emergencyThreshold;
  const [fMin, fMax] = SETTINGS_BOUNDS.emergencyFrames;
  if (t !== undefined && (typeof t !== "number" || !Number.isFinite(t) || t < tMin || t > tMax)) return "invalid_threshold";
  if (f !== undefined && (!Number.isInteger(f) || f < fMin || f > fMax)) return "invalid_frames";
  return null;
}

export function adminSettingsRouter({ auth, store }) {
  const r = Router();
  r.use(requireAuth(auth, { checkRevoked: true }), requireRole("ADMIN"));

  r.get("/", async (_req, res) => res.json({ ...SETTINGS_DEFAULTS, ...(await store.getSettings()) }));

  r.patch("/", async (req, res) => {
    const error = validateSettings(req.body);
    if (error) return res.status(400).json({ error });
    const before = { ...SETTINGS_DEFAULTS, ...(await store.getSettings()) };
    const change = Object.fromEntries(Object.keys(req.body).map((k) => [k, req.body[k]]));
    await store.updateSettings(change, req.user.uid);
    await store.addAudit({ actorUid: req.user.uid, actorRole: req.user.role, action: "SETTINGS_CHANGED", target: "settings/system",
      details: { from: Object.fromEntries(Object.keys(change).map((k) => [k, before[k]])), to: change } });
    return res.json({ ...before, ...change, updatedBy: req.user.uid });
  });

  return r;
}

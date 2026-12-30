// /api/anomalies/:id/acknowledge | /resolve - alert centre actions (AD-02, PID5).
// ACTIVE -> ACKNOWLEDGED -> RESOLVED (or ACTIVE -> RESOLVED); who and when are stored, and an audit entry is written.
import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";

const TRANSITIONS = { acknowledge: { from: ["ACTIVE"], to: "ACKNOWLEDGED" }, resolve: { from: ["ACTIVE", "ACKNOWLEDGED"], to: "RESOLVED" } };

export function anomaliesRouter({ auth, store }) {
  const r = Router();
  r.use(requireAuth(auth), requireRole("ADMIN", "OPERATOR"));

  r.post("/:id/:action", async (req, res) => {
    const t = TRANSITIONS[req.params.action];
    if (!t) return res.status(404).json({ error: "not_found" });
    const note = typeof req.body?.note === "string" ? req.body.note.slice(0, 200) : null;
    const result = await store.transitionAnomaly(req.params.id, t.from, t.to, req.user.uid, note);
    if (result === null) return res.status(404).json({ error: "not_found" });
    if (result === false) return res.status(409).json({ error: "invalid_transition" });
    await store.addAudit({ actorUid: req.user.uid, actorRole: req.user.role, action: `ANOMALY_${t.to}`,
      target: `anomalyAlerts/${req.params.id}`, details: note ? { note } : {} });
    return res.json({ id: req.params.id, status: t.to });
  });

  return r;
}

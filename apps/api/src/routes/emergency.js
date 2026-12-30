// /api/emergency/:id/route | /reject | /cancel - operator route confirmation (EV-01, Algorithm 12).
// The system never guesses the destination: a CORRIDOR command is created only for a route an operator confirmed,
// and only if consecutive junctions are linked. Route confirmation and the command are written atomically.
import { Router } from "express";
import { validateRoute } from "@tos/shared/route";
import { requireAuth, requireRole } from "../auth.js";

const DELIVERY_WINDOW_MS = 60_000;

export function emergencyRouter({ auth, store }) {
  const r = Router();
  r.use(requireAuth(auth, { checkRevoked: true }), requireRole("ADMIN", "OPERATOR"));

  const audit = (req, action, id, details = {}) =>
    store.addAudit({ actorUid: req.user.uid, actorRole: req.user.role, action, target: `emergencyEvents/${id}`, details });

  r.post("/:id/route", async (req, res) => {
    const event = await store.getEmergency(req.params.id);
    if (!event) return res.status(404).json({ error: "not_found" });
    if (event.status !== "PENDING_ROUTE") return res.status(409).json({ error: "not_pending", status: event.status });
    const route = req.body?.route;
    const ids = Array.isArray(route) ? route.filter((x) => typeof x === "string").slice(0, 10) : [];
    const network = await store.getIntersectionsByIds(ids);
    const v = validateRoute(route, network, { start: event.intersectionId, approach: event.approach });
    if (!v.ok) return res.status(400).json({ error: v.error, at: v.at });
    const now = Date.now();
    const commandId = await store.confirmEmergencyRoute(req.params.id, {
      route: v.route, uid: req.user.uid, nowMs: now,
      command: { intersectionId: v.route[0].intersectionId, type: "CORRIDOR", status: "PENDING", createdBy: req.user.uid,
        payload: { eventId: req.params.id, route: v.route }, createdAtMs: now, validUntilMs: now + DELIVERY_WINDOW_MS },
    });
    if (!commandId) return res.status(409).json({ error: "not_pending" });   // confirmed concurrently by someone else
    await audit(req, "EMERGENCY_ROUTE_CONFIRMED", req.params.id, { route: v.route, commandId });
    return res.json({ id: req.params.id, status: "ROUTE_CONFIRMED", route: v.route, commandId });
  });

  r.post("/:id/reject", async (req, res) => {
    const reason = typeof req.body?.reason === "string" ? req.body.reason.slice(0, 200) : "false detection";
    const ok = await store.setEmergencyStatus(req.params.id, ["PENDING_ROUTE"], "REJECTED", { rejectedBy: req.user.uid, reason });
    if (ok === null) return res.status(404).json({ error: "not_found" });
    if (!ok) return res.status(409).json({ error: "not_pending" });
    await audit(req, "EMERGENCY_REJECTED", req.params.id, { reason });
    return res.json({ id: req.params.id, status: "REJECTED" });
  });

  r.post("/:id/cancel", async (req, res) => {
    const event = await store.getEmergency(req.params.id);
    if (!event) return res.status(404).json({ error: "not_found" });
    if (!["ROUTE_CONFIRMED", "ACTIVE"].includes(event.status)) return res.status(409).json({ error: "not_active", status: event.status });
    const now = Date.now();
    await store.setEmergencyStatus(req.params.id, ["ROUTE_CONFIRMED", "ACTIVE"], "CANCELLED", { cancelledBy: req.user.uid });
    const commandId = await store.createCommand({ intersectionId: event.route[0].intersectionId, type: "CANCEL", status: "PENDING",
      createdBy: req.user.uid, payload: { eventId: req.params.id }, createdAtMs: now, validUntilMs: now + DELIVERY_WINDOW_MS });
    await audit(req, "EMERGENCY_CANCELLED", req.params.id, { commandId });
    return res.json({ id: req.params.id, status: "CANCELLED", commandId });
  });

  return r;
}

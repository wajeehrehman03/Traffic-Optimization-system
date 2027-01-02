// /api/simulation - Demo Mode controls (KAN-196): start/pause/resume/stop/reset, traffic profile and one-off
// scenarios (emergency, accident, camera failure, congestion). Everyone signed in can see the status; ADMIN and
// OPERATOR control it. Each change is audited and followed by an immediate tick so the dashboard reacts at once;
// the scheduled simulator function keeps it running.
import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";
import { processIngest } from "../ingestService.js";
import { PROFILES } from "../sim/demoTraffic.js";
import { MAX_MINUTES, SCENARIOS, cameraRecovery, control, emptySimulation, scenario, tick } from "../sim/engine.js";

// What the dashboard sees (the engine's model state stays on the server).
export function publicView(sim, nowMs) {
  const s = sim || emptySimulation();
  const effects = (s.state?.effects || []).filter((e) => e.until > nowMs);
  return { status: s.status, profile: s.profile, startedAt: s.startedAt, until: s.until, updatedBy: s.updatedBy,
    effects: effects.map(({ type, intersectionId, until }) => ({ type, intersectionId, until })),
    corridors: (s.state?.corridors || []).map(({ eventId, route, releaseAt }) => ({ eventId, route: route.map((r) => r.intersectionId), releaseAt })),
    profiles: Object.fromEntries(Object.entries(PROFILES).map(([k, v]) => [k, v.label])), scenarios: SCENARIOS, maxMinutes: MAX_MINUTES };
}

export function simulationRouter({ auth, store, traffic, now = Date.now }) {
  const r = Router();
  r.use(requireAuth(auth, { checkRevoked: true }));

  r.get("/", async (_req, res) => res.json(publicView(await store.getSimulation(), now())));

  const runTick = async (sim, nowMs) => {
    const ids = (await traffic.listIntersectionLimits()).map((i) => i.id).sort();
    return (await tick(sim, { traffic, intersectionIds: ids, nowMs })).sim;
  };

  r.post("/", requireRole("ADMIN", "OPERATOR"), async (req, res) => {
    const { action, profile, minutes } = req.body || {};
    const nowMs = now();
    const before = await store.getSimulation();
    let sim = control(before, action, { profile, minutes, uid: req.user.uid, nowMs });
    if (sim.error) return res.status(400).json({ error: sim.error });
    if (["start", "stop", "reset"].includes(action)) {              // scenario effects end: failed cameras come back
      const recovery = cameraRecovery(before, nowMs);
      if (recovery) await processIngest(traffic, recovery);
    }
    if (sim.status === "RUNNING") sim = await runTick(sim, nowMs);
    await store.putSimulation(sim);
    await store.addAudit({ actorUid: req.user.uid, actorRole: req.user.role, action: `SIMULATION_${String(action).toUpperCase()}`,
      target: "simulation/demo", details: { profile: sim.profile, until: sim.until } });
    return res.json(publicView(sim, nowMs));
  });

  r.post("/scenario", requireRole("ADMIN", "OPERATOR"), async (req, res) => {
    const { type, intersectionId, label, confidence, source } = req.body || {};
    const nowMs = now();
    const out = scenario(await store.getSimulation(), type, { intersectionId, nowMs, label, confidence });
    if (out.error) return res.status(400).json({ error: out.error });
    const result = await processIngest(traffic, out.body);
    await store.putSimulation(out.sim);
    await store.addAudit({ actorUid: req.user.uid, actorRole: req.user.role, action: "SIMULATION_SCENARIO",
      target: `intersections/${intersectionId}`, details: { type, ...(source === "clip" ? { source: "clip detection", label, confidence } : {}) } });
    return res.status(201).json({ type, intersectionId, emergenciesCreated: result.emergenciesCreated, anomaliesWritten: result.anomaliesWritten,
      simulation: publicView(out.sim, nowMs) });
  });

  return r;
}

// /api/overview - network summary for the Overview dashboard (KAN-194, DM-01). Every figure is computed from stored
// data (states, hourly/daily aggregates, alerts, emergencies, signal events, cameras); each comes with its window so
// the dashboard can label it. No values are invented: missing data stays null.
import { Router } from "express";
import { requireAuth } from "../auth.js";

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const STALE_MS = 90_000;
export const HEADWAY_S = 2.0;                 // saturation headway used for the queue-based waiting estimate
export const OPEN_EMERGENCY = ["PENDING_ROUTE", "ROUTE_CONFIRMED", "ACTIVE"];
export const OPEN_ALERT = ["ACTIVE", "ACKNOWLEDGED"];
// Measured validation result of the overlay model (TID6, docs/results/vd01-vd02-accuracy.md).
export const MODEL_VALIDATION = { model: "YOLOE-11L", mAP50: 0.624, dataset: "2,050 human-labelled COCO images (4 vehicle classes)", source: "TID6" };

const ms = (t) => (typeof t === "number" ? t : t?.toMillis?.() ?? (typeof t === "string" ? Date.parse(t) : null));
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round = (x, d = 1) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);
const CLASS_KEYS = ["car", "motorcycle", "autoRickshaw", "bus", "truck"];

export function summarise({ nowMs, intersections, states, cameras, hourly, daily, alerts, emergencies, signals }) {
  const byState = Object.fromEntries(states.map((s) => [s.id, s]));
  const live = states.filter((s) => s.updatedAtMs && nowMs - s.updatedAtMs <= STALE_MS && typeof s.density === "number");
  const queues = live.flatMap((s) => Object.values(s.lanes || {}).map((l) => l.queue ?? 0));

  // Last 24 h by hour, network total and class mix.
  const hours = Array.from({ length: 24 }, (_, i) => ({ hourStartMs: Math.floor(nowMs / HOUR_MS) * HOUR_MS - (23 - i) * HOUR_MS, vehicles: 0 }));
  const classes = Object.fromEntries(CLASS_KEYS.map((k) => [k, 0]));
  const perIntersection = {};
  for (const h of hourly) {
    const slot = hours.find((x) => x.hourStartMs === h.hourStartMs);
    if (slot) slot.vehicles += h.vehicles || 0;
    for (const k of CLASS_KEYS) classes[k] += h.classCounts?.[k] || 0;
    perIntersection[h.intersectionId] = (perIntersection[h.intersectionId] || 0) + (h.vehicles || 0);
  }
  // Peak hours over the last 7 days (local hour of day, from the daily aggregates' hourly arrays).
  const peak = Array.from({ length: 24 }, (_, hour) => ({ hour, vehicles: 0 }));
  for (const d of daily) (d.hourly || []).forEach((v, hour) => { if (peak[hour]) peak[hour].vehicles += v || 0; });

  const openAlerts = alerts.filter((a) => OPEN_ALERT.includes(a.status));
  const resolved = alerts.filter((a) => a.status === "RESOLVED");
  const released = emergencies.filter((e) => ms(e.activatedAt) && ms(e.releasedAt));
  const confirmed = emergencies.filter((e) => ms(e.routeConfirmedAt) && ms(e.createdAt));
  const phaseChanges = signals.filter((e) => (e.type || "PHASE_CHANGE") === "PHASE_CHANGE");
  const bySource = phaseChanges.reduce((acc, e) => ({ ...acc, [e.source]: (acc[e.source] || 0) + 1 }), {});
  const activeCameras = cameras.filter((c) => c.status === "ACTIVE" || (c.lastHeartbeatMs && nowMs - c.lastHeartbeatMs < 5 * 60_000));

  return {
    generatedAt: nowMs,
    kpis: {
      activeCameras: { value: activeCameras.length, total: cameras.length },
      activeIntersections: { value: live.length, total: intersections.length },
      vehicles24h: { value: hours.reduce((a, h) => a + h.vehicles, 0) },
      vehiclesLastHour: { value: hours[hours.length - 2].vehicles, note: "last complete hour" },
      avgWaitEstimateS: { value: queues.length ? round(mean(queues) * HEADWAY_S, 0) : null, note: "estimated from current queues x 2 s headway" },
      avgCongestionPct: { value: live.length ? round(mean(live.map((s) => s.density)) * 100, 0) : null },
      activeEmergencies: { value: emergencies.filter((e) => OPEN_EMERGENCY.includes(e.status)).length },
      openIncidents: { value: openAlerts.length },
      adaptiveSharePct: { value: phaseChanges.length ? round(((bySource.ADAPTIVE || 0) + (bySource.EMERGENCY || 0)) / phaseChanges.length * 100, 0) : null,
        note: "signal changes decided adaptively, last hour" },
      dataAvailabilityPct: { value: intersections.length ? round(live.length / intersections.length * 100, 0) : null, note: "junctions reporting in the last 90 s" },
      resolvedAnomalies7d: { value: resolved.length },
      modelValidation: MODEL_VALIDATION,
    },
    volume24h: hours,
    classDistribution: classes,
    congestion: intersections.map((i) => ({ id: i.id, name: i.name, area: i.area, density: byState[i.id]?.density ?? null,
      live: live.some((s) => s.id === i.id), vehicles24h: perIntersection[i.id] || 0 })),
    peakHours: peak,
    emergencies7d: { total: emergencies.length, released: released.length,
      avgCorridorS: round(mean(released.map((e) => (ms(e.releasedAt) - ms(e.activatedAt)) / 1000)), 0),
      avgConfirmS: round(mean(confirmed.map((e) => (ms(e.routeConfirmedAt) - ms(e.createdAt)) / 1000)), 0) },
    signalSources1h: bySource,
    alertsByType7d: alerts.reduce((acc, a) => ({ ...acc, [a.type]: (acc[a.type] || 0) + 1 }), {}),
    recentAlerts: [...alerts].sort((a, b) => ms(b.detectedAt) - ms(a.detectedAt)).slice(0, 6)
      .map((a) => ({ id: a.id, type: a.type, severity: a.severity, status: a.status, intersectionId: a.intersectionId, detectedAt: ms(a.detectedAt), workerId: a.workerId })),
  };
}

export function overviewRouter({ auth, store, now = Date.now }) {
  const r = Router();
  r.use(requireAuth(auth, { checkRevoked: true }));
  r.get("/", async (_req, res) => {
    const nowMs = now();
    const [intersections, states, cameras] = await Promise.all([store.listIntersectionIds(), store.listStates(), store.listCameraHealth()]);
    const ints = Object.values(await store.getIntersectionsByIds(intersections)).sort((a, b) => a.id.localeCompare(b.id));
    const from24 = Math.floor(nowMs / HOUR_MS) * HOUR_MS - 23 * HOUR_MS;
    const per = await Promise.all(intersections.map(async (id) => ({
      hourly: (await store.hourlyAggregates(id, from24, nowMs + HOUR_MS)).map((h) => ({ ...h, intersectionId: id })),
      daily: await store.dailyAggregates(id, nowMs - 8 * DAY_MS, nowMs),
      emergencies: await store.emergencyHistory(id, nowMs - 7 * DAY_MS, nowMs + 1),
    })));
    const [{ rows: alerts }, signals] = await Promise.all([
      store.anomalyHistory({ fromMs: nowMs - 7 * DAY_MS, toMs: nowMs + 1, limit: 500 }),
      store.signalEventsBetween(nowMs - HOUR_MS, nowMs + 1),
    ]);
    res.json(summarise({ nowMs, intersections: ints, states, cameras, alerts, signals,
      hourly: per.flatMap((p) => p.hourly), daily: per.flatMap((p) => p.daily), emergencies: per.flatMap((p) => p.emergencies) }));
  });
  return r;
}

// /api/reports/hourly - hourly traffic totals for one intersection and range (HR-01, Section 6.3 report queries).
// /api/reports/heatmap - 7 x 24 weekday/hour mean vehicles from the same hourlyAggregates (HR-02).
// /api/reports/daily - dailyAggregates built by the daily cron job (HR-02, HR-03 weekly / monthly).
// Reads only aggregates (at most 744 hourly documents = 31 days, in pages of 200), never raw snapshots.
import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";
import { heatmapGrid } from "../aggregates.js";

export const MAX_RANGE_HOURS = 744;
const INTERSECTION = /^INT-\d{3}$/;
const CLASSES = ["car", "motorcycle", "bus", "truck", "autoRickshaw"];

export function parseRange({ intersectionId, from, to }) {
  if (!INTERSECTION.test(intersectionId || "")) return { error: "invalid_intersection" };
  const f = Date.parse(from);
  const t = Date.parse(to);
  if (Number.isNaN(f) || Number.isNaN(t) || f >= t) return { error: "invalid_range" };
  if ((t - f) / 3_600_000 > MAX_RANGE_HOURS) return { error: "range_too_long" };
  return { intersectionId, fromMs: f, toMs: t };
}

export function toRow(h) {
  return {
    hourStart: new Date(h.hourStartMs).toISOString(),
    vehicles: h.vehicles || 0,
    meanDensity: h.samples ? Math.round((h.sumDensity / h.samples) * 1000) / 1000 : 0,
    maxQueue: h.maxQueue || 0,
    samples: h.samples || 0,
    classCounts: Object.fromEntries(CLASSES.map((c) => [c, h.classCounts?.[c] || 0])),
  };
}

export function toCsv(intersectionId, rows) {
  const header = ["intersectionId", "hourStartUtc", "vehicles", "meanDensity", "maxQueue", ...CLASSES];
  const lines = rows.map((r) => [intersectionId, r.hourStart, r.vehicles, r.meanDensity, r.maxQueue, ...CLASSES.map((c) => r.classCounts[c])].join(","));
  return [header.join(","), ...lines].join("\n") + "\n";
}

export function reportsRouter({ auth, store }) {
  const r = Router();
  r.use(requireAuth(auth), requireRole("ADMIN", "OPERATOR", "REPORTER"));

  const load = async (req, res) => {
    const range = parseRange(req.query);
    if (range.error) {
      res.status(400).json({ error: range.error });
      return null;
    }
    const hours = await store.hourlyAggregates(range.intersectionId, range.fromMs, range.toMs);
    return { range, rows: hours.map(toRow) };
  };

  r.get("/hourly", async (req, res) => {
    const out = await load(req, res);
    if (!out) return undefined;
    const totals = out.rows.reduce((t, row) => ({ vehicles: t.vehicles + row.vehicles, hours: t.hours + 1 }), { vehicles: 0, hours: 0 });
    return res.json({ intersectionId: out.range.intersectionId, from: new Date(out.range.fromMs).toISOString(),
      to: new Date(out.range.toMs).toISOString(), rows: out.rows, totals });
  });

  r.get("/heatmap", async (req, res) => {
    const range = parseRange(req.query);
    if (range.error) return res.status(400).json({ error: range.error });
    const hours = await store.hourlyAggregates(range.intersectionId, range.fromMs, range.toMs);
    return res.json({ intersectionId: range.intersectionId, from: new Date(range.fromMs).toISOString(),
      to: new Date(range.toMs).toISOString(), hours: hours.length, ...heatmapGrid(hours) });
  });

  r.get("/daily", async (req, res) => {
    const range = parseRange(req.query);
    if (range.error) return res.status(400).json({ error: range.error });
    const days = await store.dailyAggregates(range.intersectionId, range.fromMs, range.toMs);
    return res.json({ intersectionId: range.intersectionId, rows: days.map((d) => ({ date: d.dateKey, vehicles: d.vehicles,
      classCounts: d.classCounts, hourly: d.hourly, maxQueue: d.maxQueue, anomalies: d.anomalies, emergencies: d.emergencies })) });
  });

  r.get("/hourly.csv", async (req, res) => {
    const out = await load(req, res);
    if (!out) return undefined;
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", `attachment; filename="hourly_${out.range.intersectionId}.csv"`);
    return res.send(toCsv(out.range.intersectionId, out.rows));
  });

  return r;
}

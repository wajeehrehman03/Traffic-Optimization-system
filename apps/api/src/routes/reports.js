// /api/reports/hourly - hourly traffic totals for one intersection and range (HR-01, Section 6.3 report queries).
// /api/reports/heatmap - 7 x 24 weekday/hour mean vehicles from the same hourlyAggregates (HR-02).
// /api/reports/daily - dailyAggregates built by the daily cron job (HR-02, HR-03 weekly / monthly).
// /api/reports/export - PDF or CSV report file, downloaded directly (HR-03; Spark plan: no Cloud Storage).
// Reads only aggregates, never raw snapshots. The heat map reads one dailyAggregates document per full day (24 hourly
// totals each) and hourly documents only for partial or missing days - 28 reads for four weeks instead of 672.
import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";
import { DAY_MS, dailyToHours, fullDaysIn, heatmapGrid } from "../aggregates.js";
import { REPORT_TYPES, buildReport, reportCsv, reportPdf } from "../reportFiles.js";

export const REPORTS_PER_HOUR = 20;
const PKT = (ms) => new Date(ms + 5 * 3_600_000).toISOString().replace("T", " ").slice(0, 16);

export function parseExport({ type, format, intersectionId, from, to }) {
  if (!Object.hasOwn(REPORT_TYPES, type || "")) return { error: "invalid_type" };
  if (!["csv", "pdf"].includes(format)) return { error: "invalid_format" };
  if (!INTERSECTION.test(intersectionId || "")) return { error: "invalid_intersection" };
  const f = Date.parse(from);
  const t = Date.parse(to);
  if (Number.isNaN(f) || Number.isNaN(t) || f >= t) return { error: "invalid_range" };
  if ((t - f) / 86_400_000 > REPORT_TYPES[type]) return { error: "range_too_long", maxDays: REPORT_TYPES[type] };
  return { type, format, intersectionId, fromMs: f, toMs: t };
}

export const MAX_RANGE_HOURS = 744;
export const MAX_DAILY_HOURS = 92 * 24;          // daily summaries: up to 92 days (analytics presets up to 90 days)
const INTERSECTION = /^INT-\d{3}$/;
const CLASSES = ["car", "motorcycle", "bus", "truck", "autoRickshaw"];

export function parseRange({ intersectionId, from, to }, maxHours = MAX_RANGE_HOURS) {
  if (!INTERSECTION.test(intersectionId || "")) return { error: "invalid_intersection" };
  const f = Date.parse(from);
  const t = Date.parse(to);
  if (Number.isNaN(f) || Number.isNaN(t) || f >= t) return { error: "invalid_range" };
  if ((t - f) / 3_600_000 > maxHours) return { error: "range_too_long" };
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
    const days = fullDaysIn(range.fromMs, range.toMs);
    const daily = days.length ? await store.dailyAggregates(range.intersectionId, days[0].startMs, days.at(-1).startMs + DAY_MS, 31) : [];
    const have = new Set(daily.map((d) => d.dateKey));
    // Hourly reads only for the edges of the range and for days without a daily document (merged into segments).
    const segments = [];
    const add = (a, b) => { if (b <= a) return; const last = segments.at(-1); if (last && last[1] === a) last[1] = b; else segments.push([a, b]); };
    add(range.fromMs, days.length ? days[0].startMs : range.toMs);
    for (const d of days) if (!have.has(d.key)) add(d.startMs, d.startMs + DAY_MS);
    if (days.length) add(days.at(-1).startMs + DAY_MS, range.toMs);
    const hourly = (await Promise.all(segments.map(([a, b]) => store.hourlyAggregates(range.intersectionId, a, b)))).flat();
    const hours = [...daily.flatMap(dailyToHours), ...hourly];
    return res.json({ intersectionId: range.intersectionId, from: new Date(range.fromMs).toISOString(),
      to: new Date(range.toMs).toISOString(), hours: hours.length, sources: { dailyDocuments: daily.length, hourlyDocuments: hourly.length },
      ...heatmapGrid(hours) });
  });

  r.get("/daily", async (req, res) => {
    const range = parseRange(req.query, MAX_DAILY_HOURS);
    if (range.error) return res.status(400).json({ error: range.error });
    const days = await store.dailyAggregates(range.intersectionId, range.fromMs, range.toMs, 100);
    return res.json({ intersectionId: range.intersectionId, rows: days.map((d) => ({ date: d.dateKey, vehicles: d.vehicles,
      classCounts: d.classCounts, hourly: d.hourly, maxQueue: d.maxQueue, anomalies: d.anomalies, emergencies: d.emergencies,
      demoHours: d.demoHours ?? null, hoursWithData: d.hoursWithData })) });
  });

  // Algorithm 10: role and per-user rate limit, aggregates only, file generated in the function, reports/{id} record.
  r.get("/export", requireRole("ADMIN", "REPORTER"), async (req, res) => {
    const q = parseExport(req.query);
    if (q.error) return res.status(400).json(q);
    const started = Date.now();
    if (await store.countRecentReports(req.user.uid, started - 3_600_000) >= REPORTS_PER_HOUR) {
      return res.status(429).json({ error: "rate_limited", limitPerHour: REPORTS_PER_HOUR });
    }
    const record = { type: q.type, format: q.format.toUpperCase(), intersectionIds: [q.intersectionId], rangeStartMs: q.fromMs,
      rangeEndMs: q.toMs, requestedBy: req.user.uid, createdAtMs: started, storagePath: null };
    try {
      const inter = await store.getIntersection(q.intersectionId);
      const report = await buildReport(store, q);
      const meta = { title: `${q.type[0]}${q.type.slice(1).toLowerCase()} report - ${q.intersectionId} ${inter?.name || ""}`.trim(),
        subtitle: `Range ${PKT(q.fromMs)} to ${PKT(q.toMs)} PKT | generated ${PKT(started)} PKT | Traffic Optimization System` };
      const body = q.format === "pdf" ? await reportPdf(report, meta) : Buffer.from(reportCsv(report, meta), "utf-8");
      await store.addReport({ ...record, status: "READY", rows: report.rows.length, sizeBytes: body.length, durationMs: Date.now() - started });
      const name = `${q.type.toLowerCase()}_${q.intersectionId}_${PKT(q.fromMs).slice(0, 10)}_${PKT(q.toMs - 1).slice(0, 10)}.${q.format}`;
      res.set("Content-Type", q.format === "pdf" ? "application/pdf" : "text/csv; charset=utf-8");
      res.set("Content-Disposition", `attachment; filename="${name}"`);
      res.set("X-Rows", String(report.rows.length));
      return res.send(body);
    } catch (err) {
      await store.addReport({ ...record, status: "FAILED", durationMs: Date.now() - started }).catch(() => {});
      throw err;
    }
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

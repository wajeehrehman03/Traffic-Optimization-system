// HR-03 report files (Algorithm 10): tables built only from aggregates and event collections, written as CSV or PDF.
// HOURLY and DAILY read hourlyAggregates, WEEKLY and MONTHLY read dailyAggregates, ANOMALY and EMERGENCY read the
// event collections. Times are Asia/Karachi (UTC+5). CSV totals = sum of the aggregate documents in the range.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { DAY_MS, localDay } from "./aggregates.js";

const PKT_MS = 5 * 3600 * 1000;
const CLASSES = ["car", "motorcycle", "bus", "truck", "autoRickshaw"];
export const REPORT_TYPES = { HOURLY: 31, DAILY: 92, WEEKLY: 366, MONTHLY: 366, ANOMALY: 92, EMERGENCY: 92 };   // max days
const TRAFFIC = ["HOURLY", "DAILY", "WEEKLY", "MONTHLY"];

const pkt = (ms, len = 16) => (ms == null ? "" : new Date(ms + PKT_MS).toISOString().replace("T", " ").slice(0, len));
const tsMs = (t) => (t?.toMillis ? t.toMillis() : t ?? null);
const dayLabel = (key) => `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
const sumClasses = (into, from) => { for (const c of CLASSES) into[c] = (into[c] || 0) + (from?.[c] || 0); return into; };

function trafficRow(label, src) {
  return { label, vehicles: src.vehicles || 0, maxQueue: src.maxQueue || 0, ...Object.fromEntries(CLASSES.map((c) => [c, src.classCounts?.[c] || 0])) };
}

// Groups daily rows into periods (Monday weeks or calendar months) keyed by their first local day.
function group(days, keyOf) {
  const out = new Map();
  for (const d of days) {
    const k = keyOf(d);
    const g = out.get(k) || { label: k, days: 0, vehicles: 0, maxQueue: 0, anomalies: 0, emergencies: 0, classCounts: {} };
    g.days += 1;
    g.vehicles += d.vehicles || 0;
    g.maxQueue = Math.max(g.maxQueue, d.maxQueue || 0);
    g.anomalies += d.anomalies || 0;
    g.emergencies += d.emergencies || 0;
    sumClasses(g.classCounts, d.classCounts);
    out.set(k, g);
  }
  return [...out.values()];
}

const mondayOf = (dateMs) => {
  const local = new Date(dateMs + PKT_MS);
  return dayLabel(localDay(dateMs - ((local.getUTCDay() + 6) % 7) * DAY_MS).key);
};

// Loads the rows for one report. `store` is the Firestore store; the range is already validated.
export const DEMO_NOTE = "Data source: includes simulated demo data (Demo Mode / demo history), not camera measurements";
export const isDemoSource = (v) => typeof v === "string" && v.startsWith("demo-");

// Notes which rows of a report come from simulated data (exports must identify their source, KAN-187).
function withSource(report, demoRows) {
  return { ...report, dataSource: demoRows ? `${DEMO_NOTE} (${demoRows} of ${report.rows.length} rows)` : "Data source: camera worker measurements" };
}

export async function buildReport(store, q) {
  const report = await buildRows(store, q);
  return withSource(report, report.demoRows || 0);
}

async function buildRows(store, { type, intersectionId, fromMs, toMs }) {
  if (type === "HOURLY" || type === "DAILY") {
    const hours = await store.hourlyAggregates(intersectionId, fromMs, toMs);
    if (type === "HOURLY") {
      return { ...table(type, ["Hour (PKT)", "Vehicles", "Mean density", "Max queue", ...CLASSES, "Source"],
        hours.map((h) => ({ ...trafficRow(pkt(h.hourStartMs), h), meanDensity: h.samples ? Math.round((h.sumDensity / h.samples) * 1000) / 1000 : 0, source: h.source || "worker" })),
        ["label", "vehicles", "meanDensity", "maxQueue", ...CLASSES, "source"]), demoRows: hours.filter((h) => isDemoSource(h.source)).length };
    }
    const byDay = new Map();
    for (const h of hours) {
      const key = localDay(h.hourStartMs).key;
      const d = byDay.get(key) || { vehicles: 0, maxQueue: 0, hours: 0, classCounts: {} };
      d.vehicles += h.vehicles || 0;
      d.maxQueue = Math.max(d.maxQueue, h.maxQueue || 0);
      d.hours += 1;
      sumClasses(d.classCounts, h.classCounts);
      byDay.set(key, d);
    }
    return { ...table(type, ["Date", "Vehicles", "Hours with data", "Max queue", ...CLASSES],
      [...byDay.entries()].map(([k, d]) => ({ ...trafficRow(dayLabel(k), d), hours: d.hours })), ["label", "vehicles", "hours", "maxQueue", ...CLASSES]),
      demoRows: new Set(hours.filter((h) => isDemoSource(h.source)).map((h) => localDay(h.hourStartMs).key)).size };
  }
  if (type === "WEEKLY" || type === "MONTHLY") {
    const days = await store.dailyAggregates(intersectionId, fromMs, toMs, 366);
    const groups = group(days, type === "WEEKLY" ? (d) => mondayOf(d.dateMs) : (d) => dayLabel(d.dateKey).slice(0, 7));
    return { ...table(type, [type === "WEEKLY" ? "Week from" : "Month", "Days", "Vehicles", "Max queue", "Anomalies", "Emergencies", ...CLASSES],
      groups.map((g) => ({ ...trafficRow(g.label, g), days: g.days, anomalies: g.anomalies, emergencies: g.emergencies })),
      ["label", "days", "vehicles", "maxQueue", "anomalies", "emergencies", ...CLASSES]),
      demoRows: groups.filter((g) => days.some((d) => d.demoHours > 0 && (type === "WEEKLY" ? mondayOf(d.dateMs) : dayLabel(d.dateKey).slice(0, 7)) === g.label)).length };
  }
  if (type === "ANOMALY") {
    const rows = [];
    let afterId = null;
    do {
      const page = await store.anomalyHistory({ intersectionId, type: null, fromMs, toMs, limit: 100, afterId });
      rows.push(...page.rows);
      afterId = page.nextCursor;
    } while (afterId);
    rows.reverse();                                                  // oldest first in files
    const demoRows = rows.filter((a) => isDemoSource(a.workerId)).length;
    return { demoRows, ...table(type, ["Detected (PKT)", "Lane", "Type", "Rule", "Severity", "Status", "Resolved (PKT)"],
      rows.map((a) => ({ label: pkt(tsMs(a.detectedAt)), laneId: a.laneId || "", type: a.type, rule: a.rule, severity: a.severity,
        status: a.status, resolvedAt: pkt(tsMs(a.resolvedAt)) })), ["label", "laneId", "type", "rule", "severity", "status", "resolvedAt"]) };
  }
  const events = await store.emergencyHistory(intersectionId, fromMs, toMs);
  return { demoRows: events.filter((e) => isDemoSource(e.workerId)).length, ...table(type, ["Detected (PKT)", "Vehicle", "Approach", "Status", "Route", "Confirmed by"],
    events.map((e) => ({ label: pkt(tsMs(e.createdAt)), vehicle: e.label, approach: e.approach || "", status: e.status,
      route: (e.route || []).map((r) => r.intersectionId).join(" > "), confirmedBy: e.confirmedBy || "" })),
    ["label", "vehicle", "approach", "status", "route", "confirmedBy"]) };
}

function table(type, headers, rows, keys) {
  const summary = { rows: rows.length };
  if (TRAFFIC.includes(type)) {
    summary.vehicles = rows.reduce((s, r) => s + r.vehicles, 0);
    const peak = rows.reduce((p, r) => (r.vehicles > (p?.vehicles ?? -1) ? r : p), null);
    summary.peak = peak ? { label: peak.label, vehicles: peak.vehicles } : null;
    summary.classes = Object.fromEntries(CLASSES.map((c) => [c, rows.reduce((s, r) => s + r[c], 0)]));
  }
  return { type, headers, keys, rows, summary };
}

const cell = (v) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function reportCsv(report, meta) {
  const lines = [`# ${meta.title}`, `# ${meta.subtitle}`, ...(report.dataSource ? [`# ${report.dataSource}`] : []), report.headers.map(cell).join(",")];
  for (const r of report.rows) lines.push(report.keys.map((k) => cell(r[k])).join(","));
  if (report.summary.vehicles !== undefined) lines.push(["Total", ...report.keys.slice(1).map((k) => (k === "vehicles" || CLASSES.includes(k) ? report.rows.reduce((s, r) => s + r[k], 0) : ""))].map(cell).join(","));
  return lines.join("\n") + "\n";
}

// PDF (A4 landscape): title, range, summary, a bar chart of vehicles for traffic reports, then the table over pages.
export async function reportPdf(report, meta) {
  const doc = await PDFDocument.create();
  doc.setTitle(meta.title);
  doc.setProducer("Traffic Optimization System");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 842;
  const Hh = 595;
  const M = 36;
  const ink = rgb(0.12, 0.14, 0.18);
  const muted = rgb(0.4, 0.43, 0.48);
  const safe = (s) => String(s ?? "").replace(/[^\x20-\x7E]/g, "?");     // standard fonts: WinAnsi only
  let page = doc.addPage([W, Hh]);
  let y = Hh - M;
  const text = (s, x, size = 10, f = font, color = ink) => page.drawText(safe(s), { x, y, size, font: f, color });

  text(meta.title, M, 18, bold);
  y -= 20;
  text(meta.subtitle, M, 10, font, muted);
  y -= 14;
  if (report.dataSource) { text(report.dataSource, M, 10, bold, muted); y -= 8; }
  y -= 8;
  const s = report.summary;
  const facts = [`Rows: ${s.rows}`];
  if (s.vehicles !== undefined) {
    facts.push(`Vehicles: ${s.vehicles}`, `Peak: ${s.peak ? `${s.peak.label} (${s.peak.vehicles})` : "-"}`);
    facts.push(Object.entries(s.classes).map(([k, v]) => `${k} ${v}`).join("  "));
  }
  for (const f of facts) { text(f, M, 10); y -= 14; }

  if (s.vehicles !== undefined && report.rows.length) {                 // bar chart, single hue, recessive axis
    const chartH = 120;
    const n = report.rows.length;
    const max = Math.max(1, ...report.rows.map((r) => r.vehicles));
    const bw = (W - 2 * M) / n;
    y -= chartH + 6;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: muted });
    report.rows.forEach((r, i) => {
      const h = (r.vehicles / max) * chartH;
      if (h > 0) page.drawRectangle({ x: M + i * bw + Math.min(1, bw * 0.15), y, width: Math.max(0.5, bw - Math.min(2, bw * 0.3)), height: h, color: rgb(0.15, 0.42, 0.75) });
    });
    page.drawText(safe(`max ${max} vehicles`), { x: M, y: y + chartH + 2, size: 8, font, color: muted });
    y -= 22;
  }

  const colW = (W - 2 * M) / report.headers.length;
  const header = () => {
    report.headers.forEach((h, i) => page.drawText(safe(h), { x: M + i * colW, y, size: 8, font: bold, color: ink }));
    y -= 4;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: muted });
    y -= 11;
  };
  header();
  for (const r of report.rows) {
    if (y < M) {
      page = doc.addPage([W, Hh]);
      y = Hh - M;
      header();
    }
    report.keys.forEach((k, i) => {
      const v = safe(r[k]);
      const max = Math.max(4, Math.floor(colW / 4.6));
      page.drawText(v.length > max ? `${v.slice(0, max - 1)}~` : v, { x: M + i * colW, y, size: 8, font, color: ink });
    });
    y -= 11;
  }
  doc.getPages().forEach((p, i, all) => p.drawText(`Page ${i + 1} of ${all.length}`, { x: W - M - 60, y: 18, size: 8, font, color: muted }));
  return Buffer.from(await doc.save());
}

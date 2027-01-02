// Daily aggregates and heat-map grid (HR-02, Section 6.3 steps 2-3). Local time is Asia/Karachi (UTC+5, no DST).
const KARACHI_OFFSET_MS = 5 * 3600 * 1000;
export const DAY_MS = 24 * 3600 * 1000;
// hourlyAggregates key and fields for a timestamp, in local (Asia/Karachi) time.
export function localHour(ms) {
  const d = new Date(ms + KARACHI_OFFSET_MS);
  const pad = (n) => String(n).padStart(2, "0");
  const key = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}`;
  const hourStartMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours()) - KARACHI_OFFSET_MS;
  return { key, hourStartMs, weekday: d.getUTCDay(), hour: d.getUTCHours() };
}

// Where an hour's totals came from (KAN-188): "worker" (camera), "demo-live" (Demo Mode simulator) or
// "demo-history" (seeded); once any demo data is in an hour it stays labelled demo.
export function hourSource(current, workerId) {
  const incoming = typeof workerId === "string" && workerId.startsWith("demo-") ? "demo-live" : "worker";
  return current?.startsWith?.("demo-") ? current : incoming === "demo-live" ? incoming : current || incoming;
}

export function meanDensity(lanes) {
  const values = Object.values(lanes).map((l) => l.density ?? l.avgDensity ?? 0);
  return values.length ? Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 1000) / 1000 : 0;
}

const CLASSES = ["car", "motorcycle", "bus", "truck", "autoRickshaw"];

// Local calendar day containing `ms`: document key yyyyMMdd and its start as UTC milliseconds.
export function localDay(ms) {
  const d = new Date(ms + KARACHI_OFFSET_MS);
  const startMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - KARACHI_OFFSET_MS;
  return { key: d.toISOString().slice(0, 10).replace(/-/g, ""), startMs };
}

export function parseDay(yyyyMmDd) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(yyyyMmDd || "")) return null;
  const ms = Date.parse(`${yyyyMmDd}T00:00:00Z`);
  return Number.isNaN(ms) ? null : localDay(ms - KARACHI_OFFSET_MS);
}

// One dailyAggregates document from the day's hourlyAggregates (hourStartMs set) and the day's alert counts.
export function buildDaily(intersectionId, day, hours, counts = {}) {
  const hourly = Array(24).fill(0);
  const present = Array(24).fill(false);
  const classCounts = Object.fromEntries(CLASSES.map((c) => [c, 0]));
  let vehicles = 0;
  let maxQueue = 0;
  let demoHours = 0;
  for (const h of hours) {
    const i = Math.floor((h.hourStartMs - day.startMs) / 3_600_000);
    if (i < 0 || i > 23) continue;
    hourly[i] += h.vehicles || 0;
    present[i] = true;
    vehicles += h.vehicles || 0;
    if (h.source?.startsWith?.("demo-")) demoHours += 1;
    maxQueue = Math.max(maxQueue, h.maxQueue || 0);
    for (const c of CLASSES) classCounts[c] += h.classCounts?.[c] || 0;
  }
  return { intersectionId, dateKey: day.key, dateMs: day.startMs, vehicles, classCounts, hourly, present, maxQueue,
    hoursWithData: hours.length, demoHours, anomalies: counts.anomalies ?? 0, emergencies: counts.emergencies ?? 0 };
}

// Full local days inside [fromMs, toMs) (heat map: these come from dailyAggregates, edges from hourlyAggregates).
export function fullDaysIn(fromMs, toMs) {
  const days = [];
  let d = localDay(fromMs);
  if (d.startMs < fromMs) d = localDay(d.startMs + DAY_MS);
  for (; d.startMs + DAY_MS <= toMs; d = localDay(d.startMs + DAY_MS)) days.push(d);
  return days;
}

// A dailyAggregates document as heat-map hour entries (weekday from its local date). Older documents have no
// `present` array: a complete day counts all 24 hours, otherwise hours with traffic.
export function dailyToHours(d) {
  const [y, m, day] = [d.dateKey.slice(0, 4), d.dateKey.slice(4, 6), d.dateKey.slice(6, 8)].map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
  const present = d.present || d.hourly.map((v) => d.hoursWithData === 24 || v > 0);
  return d.hourly.flatMap((vehicles, hour) => (present[hour] ? [{ weekday, hour, vehicles }] : []));
}

// heat(d, h) = mean vehicles over the hours in range with weekday d and hour h (local); n = hours with data.
export function heatmapGrid(hours) {
  const sum = Array.from({ length: 7 }, () => Array(24).fill(0));
  const n = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const h of hours) {
    sum[h.weekday][h.hour] += h.vehicles || 0;
    n[h.weekday][h.hour] += 1;
  }
  const cells = sum.map((row, d) => row.map((s, h) => ({ mean: n[d][h] ? Math.round((s / n[d][h]) * 10) / 10 : null, n: n[d][h] })));
  const max = Math.max(0, ...cells.flat().map((c) => c.mean ?? 0));
  return { cells, max };
}

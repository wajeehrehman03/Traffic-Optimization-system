// Daily aggregates and heat-map grid (HR-02, Section 6.3 steps 2-3). Local time is Asia/Karachi (UTC+5, no DST).
const KARACHI_OFFSET_MS = 5 * 3600 * 1000;
export const DAY_MS = 24 * 3600 * 1000;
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
  const classCounts = Object.fromEntries(CLASSES.map((c) => [c, 0]));
  let vehicles = 0;
  let maxQueue = 0;
  for (const h of hours) {
    const i = Math.floor((h.hourStartMs - day.startMs) / 3_600_000);
    if (i < 0 || i > 23) continue;
    hourly[i] += h.vehicles || 0;
    vehicles += h.vehicles || 0;
    maxQueue = Math.max(maxQueue, h.maxQueue || 0);
    for (const c of CLASSES) classCounts[c] += h.classCounts?.[c] || 0;
  }
  return { intersectionId, dateKey: day.key, dateMs: day.startMs, vehicles, classCounts, hourly, maxQueue,
    hoursWithData: hours.length, anomalies: counts.anomalies ?? 0, emergencies: counts.emergencies ?? 0 };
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

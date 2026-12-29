// Simulated density feed (S1-8): stands in for the inference worker until VD-01 delivers real counts.
// Each approach does a bounded random walk around a time-of-day baseline; writes are skipped unless the
// overall density moved noticeably or a heartbeat is due, to stay within the Firestore Spark write quota.
import { densityColour } from "@tos/shared";

export const CHANGE_THRESHOLD = 0.02;
export const HEARTBEAT_MS = 60_000;
const MAX_VEHICLES_PER_APPROACH = 40;

const clamp = (x) => Math.min(1, Math.max(0, x));
const round2 = (x) => Math.round(x * 100) / 100;

// Lahore peaks: 08:00-10:00 and 17:00-20:00.
export function baseline(hour) {
  if ((hour >= 8 && hour < 10) || (hour >= 17 && hour < 20)) return 0.75;
  if (hour >= 10 && hour < 17) return 0.5;
  if (hour >= 20 && hour < 23) return 0.4;
  return 0.15;
}

export function step(prevLanes, approaches, { hour, rng = Math.random }) {
  const base = baseline(hour);
  const lanes = {};
  for (const a of approaches) {
    const prev = prevLanes?.[a]?.density ?? base;
    const density = round2(clamp(prev + (base - prev) * 0.2 + (rng() - 0.5) * 0.16));
    lanes[a] = { density, vehicleCount: Math.round(density * MAX_VEHICLES_PER_APPROACH) };
  }
  const values = Object.values(lanes).map((l) => l.density);
  const density = round2(values.reduce((s, v) => s + v, 0) / (values.length || 1));
  return { density, colour: densityColour(density), lanes };
}

export function shouldWrite(last, next, nowMs) {
  if (!last) return true;
  return Math.abs(next.density - last.density) >= CHANGE_THRESHOLD || nowMs - last.writtenAt >= HEARTBEAT_MS;
}

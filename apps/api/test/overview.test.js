import { expect, test } from "vitest";
import { HOUR_MS, summarise } from "../src/routes/overview.js";

const NOW = Date.parse("2027-01-02T10:30:00Z");
const hourStart = (k) => Math.floor(NOW / HOUR_MS) * HOUR_MS - k * HOUR_MS;

test("overview figures come from the stored data with their windows (KAN-194)", () => {
  const out = summarise({
    nowMs: NOW,
    intersections: [{ id: "INT-001", name: "A", area: "X" }, { id: "INT-002", name: "B", area: "X" }],
    states: [
      { id: "INT-001", density: 0.6, updatedAtMs: NOW - 20_000, lanes: { N1: { queue: 4 }, S1: { queue: 2 } } },
      { id: "INT-002", density: 0.9, updatedAtMs: NOW - 10 * 60_000, lanes: { N1: { queue: 8 } } },          // stale
    ],
    cameras: [{ id: "CAM-001-N", status: "ACTIVE" }, { id: "CAM-002-N", status: "OFFLINE", lastHeartbeatMs: NOW - 3_600_000 }],
    hourly: [
      { intersectionId: "INT-001", hourStartMs: hourStart(1), vehicles: 300, classCounts: { car: 200, motorcycle: 100 } },
      { intersectionId: "INT-002", hourStartMs: hourStart(1), vehicles: 100, classCounts: { car: 100 } },
      { intersectionId: "INT-001", hourStartMs: hourStart(0), vehicles: 50, classCounts: { car: 50 } },
    ],
    daily: [{ hourly: Array.from({ length: 24 }, (_, h) => (h === 18 ? 900 : 10)) }],
    alerts: [{ id: "a1", type: "CONGESTION", status: "ACTIVE", detectedAt: NOW - 1000 }, { id: "a2", type: "ACCIDENT", status: "RESOLVED", detectedAt: NOW - 5000 }],
    emergencies: [{ status: "RELEASED", createdAt: NOW - 200_000, routeConfirmedAt: NOW - 190_000, activatedAt: NOW - 180_000, releasedAt: NOW - 135_000 },
      { status: "PENDING_ROUTE", createdAt: NOW - 5000 }],
    signals: [{ type: "PHASE_CHANGE", source: "ADAPTIVE" }, { type: "PHASE_CHANGE", source: "ADAPTIVE" }, { type: "PHASE_CHANGE", source: "MANUAL" }, { type: "MODE_CHANGE", source: "FIXED_FALLBACK" }],
  });
  expect(out.kpis.activeIntersections).toEqual({ value: 1, total: 2 });
  expect(out.kpis.activeCameras).toEqual({ value: 1, total: 2 });
  expect(out.kpis.vehicles24h.value).toBe(450);
  expect(out.kpis.vehiclesLastHour.value).toBe(400);                  // last complete hour
  expect(out.kpis.avgWaitEstimateS.value).toBe(6);                    // mean queue 3 x 2 s (stale junction ignored)
  expect(out.kpis.avgCongestionPct.value).toBe(60);
  expect(out.kpis.adaptiveSharePct.value).toBe(67);                   // 2 of 3 phase changes
  expect(out.kpis).toMatchObject({ openIncidents: { value: 1 }, resolvedAnomalies7d: { value: 1 }, activeEmergencies: { value: 1 }, dataAvailabilityPct: { value: 50 } });
  expect(out.classDistribution).toMatchObject({ car: 350, motorcycle: 100 });
  expect(out.peakHours[18].vehicles).toBe(900);
  expect(out.emergencies7d).toMatchObject({ total: 2, released: 1, avgCorridorS: 45, avgConfirmS: 10 });
  expect(out.congestion.find((c) => c.id === "INT-002")).toMatchObject({ live: false, vehicles24h: 100 });
  expect(out.kpis.modelValidation.mAP50).toBe(0.624);
});

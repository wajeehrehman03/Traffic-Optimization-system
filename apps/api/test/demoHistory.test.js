import { describe, expect, it } from "vitest";
import { localHour } from "../src/trafficStore.js";
import { createRandom } from "../scripts/demo-feed.js";
import { historyEvents, hourlyDoc } from "../scripts/seed-demo-history.js";

describe("demo history (KAN-165)", () => {
  it("hourly documents use the ingest IDs and shape, labelled demo-history, with peaks at rush hour", () => {
    const rand = createRandom(1);
    const day = Date.parse("2026-12-29T19:00:00Z");                 // Wed 30 Dec 00:00 PKT
    const docs = Array.from({ length: 24 }, (_, h) => hourlyDoc("INT-001", day + h * 3_600_000, rand));
    expect(docs[9].id).toBe(`INT-001_${localHour(day + 9 * 3_600_000).key}`);
    expect(docs[9].data).toMatchObject({ intersectionId: "INT-001", hour: 9, weekday: 3, samples: 12, source: "demo-history" });
    expect(Object.keys(docs[9].data.classCounts).sort()).toEqual(["autoRickshaw", "bus", "car", "motorcycle", "truck"]);
    expect(docs[9].data.vehicles).toBeGreaterThan(docs[3].data.vehicles * 5);
    expect(docs[18].data.vehicles).toBeGreaterThan(docs[13].data.vehicles);
  });
  it("history events are resolved / released, inside the range and labelled demo-history", () => {
    const from = Date.parse("2026-12-01T00:00:00Z");
    const to = Date.parse("2026-12-30T00:00:00Z");
    const ev = historyEvents(from, to, createRandom(2), 10);
    expect(ev.anomalies).toHaveLength(10);
    expect(ev.emergencies).toHaveLength(6);
    for (const a of ev.anomalies) {
      expect(a.data).toMatchObject({ status: "RESOLVED", workerId: "demo-history" });
      expect(a.data.detectedAt.toMillis()).toBeGreaterThanOrEqual(from);
      expect(a.data.resolvedAt.toMillis()).toBeGreaterThan(a.data.acknowledgedAt.toMillis());
    }
    expect(ev.emergencies.every((e) => e.data.status === "RELEASED" && e.data.route.length === 4)).toBe(true);
  });
});

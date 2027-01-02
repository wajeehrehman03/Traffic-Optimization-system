import { describe, expect, it } from "vitest";
import { buildDaily, heatmapGrid, localDay, parseDay } from "../src/aggregates.js";

const H = 3_600_000;

describe("daily aggregates and heat map (HR-02)", () => {
  it("local day is Asia/Karachi: 19:00 UTC starts the next day", () => {
    expect(localDay(Date.parse("2026-12-29T18:59:59Z"))).toEqual({ key: "20261229", startMs: Date.parse("2026-12-28T19:00:00Z") });
    expect(localDay(Date.parse("2026-12-29T19:00:00Z")).key).toBe("20261230");
    expect(parseDay("2026-12-30")).toEqual({ key: "20261230", startMs: Date.parse("2026-12-29T19:00:00Z") });
    expect(parseDay("30-12-2026")).toBeNull();
  });

  it("builds one day from its hourly documents: 24 hourly totals, class totals, counts", () => {
    const day = parseDay("2026-12-30");
    const hours = [0, 8, 8.5, 23].filter(Number.isInteger).map((i) => ({ hourStartMs: day.startMs + i * H, vehicles: 10 * (i + 1),
      maxQueue: i, classCounts: { car: 5 * (i + 1), bus: 5 * (i + 1) } }));
    hours.push({ hourStartMs: day.startMs + 24 * H, vehicles: 999 });             // next day: ignored
    const d = buildDaily("INT-001", day, hours, { anomalies: 3, emergencies: 1 });
    expect(d.hourly[0]).toBe(10);
    expect(d.hourly[8]).toBe(90);
    expect(d.hourly[23]).toBe(240);
    expect(d.vehicles).toBe(340);
    expect(d.classCounts).toEqual({ car: 170, motorcycle: 0, bus: 170, truck: 0, autoRickshaw: 0 });
    expect(d).toMatchObject({ intersectionId: "INT-001", dateKey: "20261230", maxQueue: 23, anomalies: 3, emergencies: 1 });
  });

  it("heat map cell = mean vehicles of the hours with that weekday and hour; empty cells are null", () => {
    const g = heatmapGrid([{ weekday: 1, hour: 8, vehicles: 100 }, { weekday: 1, hour: 8, vehicles: 50 }, { weekday: 5, hour: 18, vehicles: 300 }]);
    expect(g.cells).toHaveLength(7);
    expect(g.cells.every((r) => r.length === 24)).toBe(true);
    expect(g.cells[1][8]).toEqual({ mean: 75, n: 2 });
    expect(g.cells[5][18]).toEqual({ mean: 300, n: 1 });
    expect(g.cells[0][0]).toEqual({ mean: null, n: 0 });
    expect(g.max).toBe(300);
  });
});

describe("heat map from daily documents (KAN-170)", () => {
  it("full days inside a range, and daily documents as weekday/hour entries", async () => {
    const { fullDaysIn, dailyToHours } = await import("../src/aggregates.js");
    const days = fullDaysIn(Date.parse("2026-12-01T10:00:00Z"), Date.parse("2026-12-04T10:00:00Z"));
    expect(days.map((d) => d.key)).toEqual(["20261202", "20261203"]);            // 1 Dec and 4 Dec are partial
    const present = Array(24).fill(false);
    present[8] = present[9] = true;
    const hourly = Array(24).fill(0);
    hourly[8] = 40; hourly[9] = 60;
    expect(dailyToHours({ dateKey: "20261230", hourly, present })).toEqual([{ weekday: 3, hour: 8, vehicles: 40 }, { weekday: 3, hour: 9, vehicles: 60 }]);
    expect(dailyToHours({ dateKey: "20261230", hourly: Array(24).fill(5), hoursWithData: 24 })).toHaveLength(24);   // older docs
  });
});

it("hour source: any demo data keeps the hour labelled demo (KAN-188)", async () => {
  const { hourSource, buildDaily, localDay } = await import("../src/aggregates.js");
  expect(hourSource(undefined, "laptop-worker")).toBe("worker");
  expect(hourSource(undefined, "demo-sim")).toBe("demo-live");
  expect(hourSource("worker", "demo-sim")).toBe("demo-live");
  expect(hourSource("demo-history", "laptop-worker")).toBe("demo-history");
  const day = localDay(Date.parse("2027-01-01T12:00:00Z"));
  const d = buildDaily("INT-001", day, [{ hourStartMs: day.startMs, vehicles: 5, source: "demo-live" }, { hourStartMs: day.startMs + 3_600_000, vehicles: 7, source: "worker" }]);
  expect(d.demoHours).toBe(1);
});

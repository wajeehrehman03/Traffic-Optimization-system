import { describe, expect, test } from "vitest";
import { isDemoItem, planHistory } from "../scripts/demo-data.js";

const NOW = Date.parse("2027-01-02T10:00:00Z");

describe("demo data tool (KAN-188)", () => {
  test("history covers complete local days before today, skips hours that exist, all labelled demo-history", () => {
    const existing = new Set(["INT-001_2027010100"]);
    const { hourly, daily } = planHistory(["INT-001", "INT-002"], NOW, 2, existing);
    expect(hourly).toHaveLength(2 * 24 * 2 - 1);
    expect(hourly.every((h) => h.source === "demo-history" && h.__typename === "HourlyAggregate")).toBe(true);
    expect(hourly.map((h) => h.id)).not.toContain("INT-001_2027010100");
    expect(daily.map((d) => d.id).sort()).toEqual(["INT-001_20261231", "INT-001_20270101", "INT-002_20261231", "INT-002_20270101"]);
    const d = daily.find((x) => x.id === "INT-001_20270101");
    expect(d.hourly).toHaveLength(24);
    expect(d.vehicles).toBe(d.hourly.reduce((a, b) => a + b, 0));
  });

  test("only labelled records count as demo", () => {
    expect(isDemoItem({ source: "demo-history" })).toBe(true);
    expect(isDemoItem({ workerId: "demo-sim" })).toBe(true);
    expect(isDemoItem({ workerId: "laptop-worker" })).toBe(false);
    expect(isDemoItem({ source: "worker" })).toBe(false);
  });
});

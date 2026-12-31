import { describe, expect, it } from "vitest";
import { validatePayload } from "../src/routes/ingest.js";
import { percentile, summary } from "../scripts/load-test.js";

describe("TID30 load test helpers (KAN-88)", () => {
  it("one valid summary per intersection carries the lanes of all four cameras", () => {
    const s = summary("INT-007", ["N", "E", "S", "W"], 3, Date.parse("2026-12-31T00:00:00Z"));
    expect(validatePayload(s)).toBeNull();
    expect(Object.keys(s.state.lanes)).toHaveLength(16);
    expect(validatePayload(summary("INT-007", ["N"], 3, 0))).toBeNull();
  });
  it("percentiles", () => {
    expect(percentile([5, 1, 4, 2, 3], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentile([], 95)).toBeNull();
  });
});

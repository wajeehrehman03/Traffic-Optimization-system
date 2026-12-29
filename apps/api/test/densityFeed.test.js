import { describe, expect, it } from "vitest";
import { baseline, HEARTBEAT_MS, shouldWrite, step } from "../src/sim/densityFeed.js";

const seq = (...values) => { let i = 0; return () => values[i++ % values.length]; };

describe("simulated density feed (S1-8)", () => {
  it("is busier at peak hours than at night", () => {
    expect(baseline(9)).toBeGreaterThan(baseline(13));
    expect(baseline(13)).toBeGreaterThan(baseline(3));
  });

  it("keeps every approach density within 0..1 and derives colour from the mean", () => {
    const high = step({ N: { density: 0.99 }, E: { density: 0.99 } }, ["N", "E"], { hour: 18, rng: () => 1 });
    expect(high.lanes.N.density).toBeLessThanOrEqual(1);
    expect(high.colour).toBe("red");
    const low = step({ N: { density: 0.01 } }, ["N"], { hour: 3, rng: () => 0 });
    expect(low.lanes.N.density).toBeGreaterThanOrEqual(0);
    expect(low.colour).toBe("green");
  });

  it("reports a vehicle count per approach", () => {
    const s = step(null, ["N", "S"], { hour: 13, rng: seq(0.5) });
    expect(s.lanes.N).toEqual({ density: 0.5, vehicleCount: 20 });
    expect(s.density).toBe(0.5);
    expect(s.colour).toBe("amber");
  });

  it("writes only on a noticeable change or when the heartbeat is due", () => {
    const last = { density: 0.5, writtenAt: 0 };
    expect(shouldWrite(null, { density: 0.5 }, 0)).toBe(true);
    expect(shouldWrite(last, { density: 0.51 }, 5_000)).toBe(false);
    expect(shouldWrite(last, { density: 0.53 }, 5_000)).toBe(true);
    expect(shouldWrite(last, { density: 0.5 }, HEARTBEAT_MS)).toBe(true);
  });
});

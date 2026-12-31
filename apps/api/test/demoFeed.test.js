import { describe, expect, it } from "vitest";
import { validatePayload } from "../src/routes/ingest.js";
import { CAMERA_HEARTBEAT_MS, SNAPSHOT_MS, STATE_HEARTBEAT_MS, buildEnvelope, createRandom, newIntersection, stepSignal } from "../scripts/demo-feed.js";

const T0 = Date.parse("2026-12-31T04:00:00Z");             // 09:00 PKT, morning peak

describe("demo feeder (KAN-165)", () => {
  it("every envelope passes the real ingest validation and is labelled demo-feed", () => {
    const rand = createRandom(3);
    const its = ["INT-001", "INT-007", "INT-016"].map((id) => newIntersection(id, T0, rand));
    let seq = 0;
    let sent = 0;
    for (let t = 0; t < 10 * 60_000; t += 5_000) {
      for (const it of its) {
        const body = buildEnvelope(it, { nowMs: T0 + t, seq: ++seq, bootId: "run-test", rand });
        if (!body) continue;
        sent += 1;
        expect(body.workerId).toBe("demo-feed");
        expect(validatePayload(body)).toBeNull();
      }
    }
    expect(sent).toBeGreaterThan(0);
  });

  it("state at least every 20 s, snapshot every 5 min, camera heartbeat every 2 min", () => {
    const rand = createRandom(5);
    const it = newIntersection("INT-009", T0, rand);
    const seen = { state: [], snapshots: [], cameras: [] };
    for (let t = 0; t <= 10 * 60_000; t += 5_000) {
      const body = buildEnvelope(it, { nowMs: T0 + t, seq: t / 5_000 + 1, bootId: "b", rand }) || {};
      for (const k of Object.keys(seen)) if (body[k]) seen[k].push(t);
    }
    const maxGap = (xs) => Math.max(...xs.slice(1).map((x, i) => x - xs[i]));
    expect(maxGap(seen.state)).toBeLessThanOrEqual(STATE_HEARTBEAT_MS);
    expect(seen.snapshots.length).toBeGreaterThanOrEqual(2);
    expect(maxGap(seen.snapshots)).toBe(SNAPSHOT_MS);
    expect(maxGap(seen.cameras)).toBe(CAMERA_HEARTBEAT_MS);
  });

  it("signal cycle: green 20-50 s, then 3 s yellow and 2 s all-red before the other phase", () => {
    const it = newIntersection("INT-012", T0, createRandom(7));
    const events = [];
    for (let t = 0; t < 5 * 60_000; t += 1_000) {
      const e = stepSignal(it, T0 + t);
      if (e) events.push({ ...e, at: t });
    }
    expect(events[0].oldPhase).toBe("NONE");
    for (let k = 1; k < events.length; k++) {
      expect(events[k].oldPhase).toBe(events[k - 1].newPhase);
      expect(events[k].newPhase).not.toBe(events[k - 1].newPhase);
      expect(events[k].at - events[k - 1].at).toBeGreaterThanOrEqual((events[k - 1].greenSec + 5) * 1000);
    }
    expect(events.every((e) => e.greenSec >= 20 && e.greenSec <= 50 && e.source === "ADAPTIVE")).toBe(true);
  });

  it("signals can be left to a worker (SUMO corridor) with signals: false", () => {
    const rand = createRandom(9);
    const it = newIntersection("INT-002", T0, rand);
    for (let t = 0; t < 3 * 60_000; t += 5_000) {
      const body = buildEnvelope(it, { nowMs: T0 + t, seq: t + 1, bootId: "b", rand, signals: false });
      expect(body?.signals).toBeUndefined();
    }
  });
});

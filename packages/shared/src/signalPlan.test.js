import { strict as assert } from "node:assert";
import { test } from "node:test";
import { phaseMeasures, recommendedGreen, score, signalPlan } from "./signalPlan.js";

test("phase measures follow the worker: densest lane, longest queue / 8, queued vehicles summed", () => {
  const m = phaseMeasures({ N1: { density: 0.3, queue: 2 }, S1: { density: 0.7, queue: 6 }, E1: { density: 0.2, queue: 1 } });
  assert.deepEqual(m.NS, { D: 0.7, Q: 0.75, W: 0, queued: 8 });
  assert.equal(m.EW.queued, 1);
});

test("score uses the 0.40 / 0.35 / 0.25 weights and caps the wait at 120 s", () => {
  assert.equal(score({ D: 1, Q: 1, W: 240 }), 1);
  assert.equal(Math.round(score({ D: 0.5, Q: 0.5, W: 60 }) * 1000) / 1000, 0.5);
});

test("recommended green = min + 2 s per queued vehicle within the limits", () => {
  assert.equal(recommendedGreen({ queued: 8 }, { minGreenSec: 10, maxGreenSec: 60 }), 26);
  assert.equal(recommendedGreen({ queued: 40 }, { minGreenSec: 10, maxGreenSec: 60 }), 60);
});

test("plan for a live junction: red phase accumulates wait and can take the priority", () => {
  const now = Date.parse("2027-01-02T10:00:40Z");
  const state = { lanes: { N1: { density: 0.2, queue: 1 }, S1: { density: 0.2, queue: 0 }, E1: { density: 0.8, queue: 6 }, W1: { density: 0.6, queue: 5 } },
    signal: { phase: "NS", mode: "ADAPTIVE", greenStart: "2027-01-02T10:00:00Z", greenEndsAt: "2027-01-02T10:00:30Z" } };
  const p = signalPlan(state, { minGreenSec: 10, maxGreenSec: 60 }, now);
  assert.equal(p.current, "NS");
  assert.equal(p.next, "EW");
  assert.equal(p.best, "EW");
  assert.equal(p.currentGreenS, 30);
  assert.equal(p.phases.EW.W, 40);
  assert.equal(p.phases.EW.recommendedGreenS, 32);
  assert.match(p.decision, /EW has the higher priority/);
  assert.equal(signalPlan(null).decision, "No signal data");
});

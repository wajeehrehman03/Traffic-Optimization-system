import { test } from "node:test";
import assert from "node:assert/strict";
import { validateRoute } from "./route.js";

const net = {
  "INT-001": { links: [{ to: "INT-002", phase: "EW" }] },
  "INT-002": { links: [{ to: "INT-001", phase: "EW" }, { to: "INT-003", phase: "NS" }] },
  "INT-003": { links: [{ to: "INT-002", phase: "NS" }] },
  "INT-009": { links: [] },
};

test("derives the phase at each junction from the link it leaves on; last keeps the entry movement", () => {
  const v = validateRoute(["INT-001", "INT-002", "INT-003"], net, { start: "INT-001" });
  assert.deepEqual(v, { ok: true, route: [{ intersectionId: "INT-001", phase: "EW" }, { intersectionId: "INT-002", phase: "NS" },
    { intersectionId: "INT-003", phase: "NS" }] });
});

test("rejects unlinked, unknown, repeated or wrongly started routes", () => {
  assert.equal(validateRoute(["INT-001", "INT-003"], net).error, "junctions_not_linked");
  assert.equal(validateRoute(["INT-001", "INT-404"], net).error, "unknown_intersection");
  assert.equal(validateRoute(["INT-001", "INT-002", "INT-001"], net).error, "route_repeats_junction");
  assert.equal(validateRoute(["INT-002", "INT-001"], net, { start: "INT-001" }).error, "route_must_start_at_detection");
  assert.equal(validateRoute([], net).error, "invalid_route_length");
});

test("a single-junction route uses the detection approach", () => {
  assert.equal(validateRoute(["INT-009"], net, { approach: "S" }).route[0].phase, "NS");
  assert.equal(validateRoute(["INT-009"], net, { approach: "E" }).route[0].phase, "EW");
});

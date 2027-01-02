import { test } from "node:test";
import assert from "node:assert/strict";
import { densityColour, ROLES } from "./index.js";

test("density colour follows the DM-01 thresholds", () => {
  assert.equal(densityColour(0.2), "green");
  assert.equal(densityColour(0.4), "amber");
  assert.equal(densityColour(0.7), "amber");
  assert.equal(densityColour(0.71), "red");
});

test("three roles are defined", () => {
  assert.deepEqual([...ROLES], ["ADMIN", "OPERATOR", "REPORTER"]);
});

test("four-level traffic scale matches the map thresholds", async () => {
  const { trafficLevel, densityColour } = await import("./index.js");
  assert.equal(trafficLevel(0.2).key, "normal");
  assert.equal(trafficLevel(0.4).key, "moderate");
  assert.equal(trafficLevel(0.72).key, "heavy");
  assert.equal(trafficLevel(0.9).key, "severe");
  assert.equal(trafficLevel(null), null);
  assert.equal(densityColour(0.72), "red");        // heavy and severe are the map's red
});

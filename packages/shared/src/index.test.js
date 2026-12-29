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

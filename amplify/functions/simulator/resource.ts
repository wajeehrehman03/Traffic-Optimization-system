import { defineFunction } from "@aws-amplify/backend";

// Demo Mode engine (KAN-196): runs every minute; while the simulation is RUNNING it ticks every 10 s for ~40 s and
// saves the engine state. When Demo Mode is off a run only reads one record and exits.
export const simulator = defineFunction({
  name: "simulator",
  entry: "./handler.ts",
  runtime: 22,
  memoryMB: 256,
  timeoutSeconds: 55,                       // must stay below the 1-minute schedule
  resourceGroupName: "data",
  schedule: "every 1m",
});

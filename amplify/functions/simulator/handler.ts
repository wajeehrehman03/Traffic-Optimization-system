import { Amplify } from "aws-amplify";
import { generateClient } from "aws-amplify/data";
import { getAmplifyDataClientConfig } from "@aws-amplify/backend/function/runtime";
import { env } from "$amplify/env/simulator";
// @ts-ignore - plain JavaScript modules of the API workspace
import { amplifyData } from "../../../apps/api/src/amplifyData.js";
// @ts-ignore
import { amplifyStore, amplifyTrafficStore } from "../../../apps/api/src/amplifyStore.js";
// @ts-ignore
import { TICK_MS, tick } from "../../../apps/api/src/sim/engine.js";

const { resourceConfig, libraryOptions } = await getAmplifyDataClientConfig(env);
Amplify.configure(resourceConfig, libraryOptions);
const client = generateClient({ authMode: "iam" });
const db = amplifyData(async (query: string, variables: Record<string, unknown>) => {
  try {
    return await client.graphql({ query, variables });
  } catch (err: any) {
    if (err?.errors) return { data: err.data, errors: err.errors };
    throw err;
  }
});
const store = amplifyStore(db);
const traffic = amplifyTrafficStore(db);
const RUN_MS = 52_000;              // ticks at 0, 10, ... 50 s; no sleep after the last one (58 s timeout)

export const handler = async () => {
  let sim: any = await (store as any).getSimulation();
  if (sim?.status !== "RUNNING") return { status: sim?.status || "STOPPED" };
  const ids = (await (traffic as any).listIntersectionLimits()).map((i: any) => i.id).sort();
  const start = Date.now();
  let ticks = 0;
  while (Date.now() - start < RUN_MS) {
    const t0 = Date.now();
    // Re-read every tick: pause/stop, profile changes and scenarios from the dashboard are stored in the same record.
    const latest: any = await (store as any).getSimulation();
    if (latest?.status !== "RUNNING" || latest.runId !== sim.runId) { sim = latest; break; }
    sim = latest;
    const out: any = await (tick as any)(sim, { traffic, intersectionIds: ids, nowMs: Date.now() });
    sim = out.sim;
    await (store as any).putSimulation(sim);
    ticks += 1;
    const nextTickAt = t0 - start + TICK_MS;                             // offset of the next tick in this run
    if (out.expired || nextTickAt > RUN_MS) break;
    await new Promise((r) => setTimeout(r, Math.max(0, TICK_MS - (Date.now() - t0))));
  }
  console.log(`simulator: ${ticks} ticks, status ${sim?.status}`);
  return { ticks, status: sim?.status };
};

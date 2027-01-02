import { Amplify } from "aws-amplify";
import { generateClient } from "aws-amplify/data";
import { getAmplifyDataClientConfig } from "@aws-amplify/backend/function/runtime";
import { env } from "$amplify/env/daily-aggregates";
// @ts-ignore - plain JavaScript modules of the API workspace
import { amplifyData } from "../../../apps/api/src/amplifyData.js";
// @ts-ignore
import { amplifyStore } from "../../../apps/api/src/amplifyStore.js";
// @ts-ignore
import { runDailyAggregates } from "../../../apps/api/src/routes/cron.js";

const { resourceConfig, libraryOptions } = await getAmplifyDataClientConfig(env);
Amplify.configure(resourceConfig, libraryOptions);
const client = generateClient({ authMode: "iam" });
const store = amplifyStore(amplifyData(async (query: string, variables: Record<string, unknown>) => {
  try {
    return await client.graphql({ query, variables });
  } catch (err: any) {
    if (err?.errors) return { data: err.data, errors: err.errors };
    throw err;
  }
}));

// Scheduled run: yesterday + missing days of the last 7; {"date": "YYYY-MM-DD"} rebuilds one day.
export const handler = async (event: { date?: string } = {}) => {
  const out: any = await (runDailyAggregates as any)(store, { date: event?.date, nowMs: Date.now() });
  if (out.error) throw new Error(out.error);
  console.log(`daily aggregates: built ${out.built.length} for ${out.days.join(",")}`);
  return out;
};

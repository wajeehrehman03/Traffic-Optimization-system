// AWS Lambda entry points (KAN-166, AWS migration). The same Express app as on Vercel, wrapped by serverless-http
// for a Lambda Function URL (payload v2), and a scheduled handler for EventBridge Scheduler that builds the daily
// aggregates (replaces Vercel Cron, so no CRON_SECRET is needed: only the scheduler can invoke it).
import serverless from "serverless-http";
import { createApp } from "./app.js";
import { runDailyAggregates } from "./routes/cron.js";

let api;
export const handler = async (event, context) => {
  api ??= serverless(createApp());
  return api(event, context);
};

// EventBridge Scheduler target: {"date": "YYYY-MM-DD"} rebuilds one day; an empty input runs the normal job.
export const dailyAggregatesHandler = async (event = {}, _context, deps = {}) => {
  const store = deps.store ?? (await loadStore());
  const out = await runDailyAggregates(store, { date: event.date, nowMs: deps.nowMs ?? Date.now() });
  if (out.error) throw new Error(out.error);
  console.log(`daily aggregates: built ${out.built.length} for ${out.days.join(",")}`);
  return out;
};

async function loadStore() {
  const [{ adminDb }, { firestoreStore }] = await Promise.all([import("./firebase.js"), import("./store.js")]);
  return firestoreStore(adminDb());
}

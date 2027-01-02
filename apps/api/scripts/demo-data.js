// Demo data tool for the AWS backend (KAN-188). Demo records are always labelled - hourly aggregates with
// source "demo-history", events with a workerId starting "demo-" - and written with create-if-absent, so genuine
// records are never overwritten or removed.
//
//   node scripts/demo-data.js status                         counts of demo vs other records
//   node scripts/demo-data.js seed [--days 90]               history for every junction (skips hours that exist)
//   node scripts/demo-data.js reset                          stop Demo Mode, resolve open demo alerts, release demo
//                                                            emergencies, cameras back online
//   node scripts/demo-data.js remove [--yes]                 delete all demo records (dry run without --yes)
//   node scripts/demo-data.js relabel                        label hours written before sources were recorded
//                                                            (demo-live when a demo snapshot fed the hour) and
//                                                            count demoHours in daily summaries
//   options: --region ap-southeast-2  --api-id <AppSync API id> (when the account has several Amplify branches)
import { DAY_MS, buildDaily, localDay } from "../src/aggregates.js";
import { createRandom } from "../src/sim/demoTraffic.js";
import { toItem } from "./migrate-to-aws.js";
import { historyEvents, hourlyDoc } from "./seed-demo-history.js";

const H = 3_600_000;
export const DEMO_SOURCE = "demo-history";
export const isDemoItem = (item) => (typeof item?.source === "string" && item.source.startsWith("demo-")) || (typeof item?.workerId === "string" && item.workerId.startsWith("demo-"));

// Hourly docs for the complete local days in [today - days, yesterday] that are missing; returns DynamoDB items.
export function planHistory(intersectionIds, nowMs, days, existingIds = new Set(), rand = createRandom(20270102)) {
  const today = localDay(nowMs);
  const hourly = [];
  const daily = [];
  for (let d = days; d >= 1; d--) {
    const day = localDay(today.startMs - d * DAY_MS + H);
    for (const id of intersectionIds) {
      const hours = [];
      for (let h = 0; h < 24; h++) {
        const doc = hourlyDoc(id, day.startMs + h * H, rand);
        const item = toItem("HourlyAggregate", doc.id, doc.data);
        hours.push({ ...doc.data, hourStartMs: day.startMs + h * H });
        if (!existingIds.has(doc.id)) hourly.push(item);
      }
      const built = buildDaily(id, day, hours);
      daily.push(toItem("DailyAggregate", `${id}_${day.key.replace(/-/g, "")}`, { ...built, date: built.dateMs, builtAt: nowMs,
        expireAt: Math.floor((built.dateMs + 730 * DAY_MS) / 1000) }));
    }
  }
  return { hourly, daily };
}

async function aws(region, apiId) {
  const { DynamoDBClient, ListTablesCommand } = await import("@aws-sdk/client-dynamodb");
  const lib = await import("@aws-sdk/lib-dynamodb");
  const ddb = new DynamoDBClient({ region });
  const names = (await ddb.send(new ListTablesCommand({}))).TableNames;
  const ids = [...new Set(names.filter((t) => /^Intersection-[a-z0-9]+-NONE$/.test(t)).map((t) => t.split("-")[1]))];
  const api = apiId || (ids.length === 1 ? ids[0] : null);
  if (!api) throw new Error(`several Amplify backends (${ids.join(", ")}): pass --api-id`);
  const doc = lib.DynamoDBDocumentClient.from(ddb, { marshallOptions: { removeUndefinedValues: true } });
  const table = (model) => `${model}-${api}-NONE`;
  const scan = async (model, projection) => {
    const out = [];
    let ExclusiveStartKey;
    do {
      const r = await doc.send(new lib.ScanCommand({ TableName: table(model), ExclusiveStartKey, ...(projection ? { ProjectionExpression: projection.expr, ExpressionAttributeNames: projection.names } : {}) }));
      out.push(...r.Items);
      ExclusiveStartKey = r.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return out;
  };
  const putIfAbsent = async (model, items, concurrency = 20) => {
    let written = 0;
    for (let k = 0; k < items.length; k += concurrency) {
      const res = await Promise.allSettled(items.slice(k, k + concurrency).map((Item) => doc.send(new lib.PutCommand({ TableName: table(model), Item,
        ConditionExpression: "attribute_not_exists(id)" }))));
      written += res.filter((r) => r.status === "fulfilled").length;
      const bad = res.find((r) => r.status === "rejected" && r.reason?.name !== "ConditionalCheckFailedException");
      if (bad) throw bad.reason;
    }
    return written;
  };
  const update = (model, id, set) => {
    const keys = Object.keys(set);
    return doc.send(new lib.UpdateCommand({ TableName: table(model), Key: { id }, UpdateExpression: `SET ${keys.map((k, i) => `#k${i} = :v${i}`).join(", ")}`,
      ExpressionAttributeNames: Object.fromEntries(keys.map((k, i) => [`#k${i}`, k])), ExpressionAttributeValues: Object.fromEntries(keys.map((k, i) => [`:v${i}`, set[k]])) }));
  };
  const remove = (model, id) => doc.send(new lib.DeleteCommand({ TableName: table(model), Key: { id } }));
  return { api, scan, putIfAbsent, update, remove };
}

const EVENT_MODELS = ["AnomalyAlert", "EmergencyEvent", "SignalEvent", "TrafficSnapshot", "TrafficState"];

async function main() {
  const [cmd] = process.argv.slice(2);
  const opt = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
  const yes = process.argv.includes("--yes");
  const db = await aws(opt("--region", process.env.AWS_REGION || "ap-southeast-2"), opt("--api-id"));
  const nowMs = Date.now();
  const stamp = new Date(nowMs).toISOString();

  if (cmd === "status") {
    for (const model of ["HourlyAggregate", ...EVENT_MODELS]) {
      const items = await db.scan(model, { expr: "id, #s, workerId", names: { "#s": "source" } });
      console.log(`${model}: ${items.filter(isDemoItem).length} demo / ${items.filter((i) => !isDemoItem(i)).length} other`);
    }
  } else if (cmd === "seed") {
    const days = Number(opt("--days", 90));
    const ids = (await db.scan("Intersection", { expr: "id" })).map((i) => i.id).sort();
    const existing = new Set((await db.scan("HourlyAggregate", { expr: "id" })).map((i) => i.id));
    const existingDaily = new Set((await db.scan("DailyAggregate", { expr: "id" })).map((i) => i.id));
    const { hourly, daily } = planHistory(ids, nowMs, days, existing);
    const events = historyEvents(nowMs - days * DAY_MS, nowMs - DAY_MS, createRandom(90), Math.round(days * 1.5));
    const alerts = events.anomalies.map((e) => toItem("AnomalyAlert", e.id.replace("_v1_", "_v2_"), { ...e.data, feed: "all" }));
    const emergencies = events.emergencies.map((e) => toItem("EmergencyEvent", e.id.replace("_v1_", "_v2_"), e.data));
    console.log(`seed ${days} days for ${ids.length} junctions: ${hourly.length} missing hours, ${alerts.length} alerts, ${emergencies.length} emergencies`);
    console.log(`  hourly written ${await db.putIfAbsent("HourlyAggregate", hourly)}`);
    console.log(`  daily written ${await db.putIfAbsent("DailyAggregate", daily.filter((d) => !existingDaily.has(d.id)))}`);
    console.log(`  alerts written ${await db.putIfAbsent("AnomalyAlert", alerts)}, emergencies written ${await db.putIfAbsent("EmergencyEvent", emergencies)}`);
  } else if (cmd === "reset") {
    const sim = (await db.scan("Simulation")).find((s) => s.id === "demo");
    if (sim && sim.status !== "STOPPED") await db.update("Simulation", "demo", { status: "STOPPED", updatedBy: "demo-data reset", updatedAt: stamp });
    const alerts = (await db.scan("AnomalyAlert")).filter((a) => isDemoItem(a) && ["ACTIVE", "ACKNOWLEDGED"].includes(a.status));
    for (const a of alerts) await db.update("AnomalyAlert", a.id, { status: "RESOLVED", resolvedAt: stamp, resolvedBy: "demo-data reset", updatedAt: stamp });
    const evs = (await db.scan("EmergencyEvent")).filter((e) => isDemoItem(e) && ["PENDING_ROUTE", "ROUTE_CONFIRMED", "ACTIVE"].includes(e.status));
    for (const e of evs) await db.update("EmergencyEvent", e.id, { status: "RELEASED", releasedAt: stamp, detail: "closed by demo-data reset", updatedAt: stamp });
    const cams = (await db.scan("Camera")).filter((c) => c.scheme === "demo" && c.status !== "ACTIVE");
    for (const c of cams) await db.update("Camera", c.id, { status: "ACTIVE", updatedAt: stamp });
    console.log(`reset: Demo Mode stopped, ${alerts.length} alerts resolved, ${evs.length} emergencies released, ${cams.length} cameras back online`);
  } else if (cmd === "remove") {
    const hourly = (await db.scan("HourlyAggregate", { expr: "id, #s, intersectionId, dateKeyLocal", names: { "#s": "source" } }));
    const demoHours = hourly.filter(isDemoItem);
    const genuineDays = new Set(hourly.filter((h) => !isDemoItem(h)).map((h) => h.id.slice(0, 16)));   // INT-xxx_yyyyMMdd
    const dailies = (await db.scan("DailyAggregate", { expr: "id" })).filter((d) => !genuineDays.has(d.id.slice(0, 16)));
    const events = {};
    for (const m of EVENT_MODELS) events[m] = (await db.scan(m, { expr: "id, workerId, #s", names: { "#s": "source" } })).filter(isDemoItem);
    console.log(`remove${yes ? "" : " (dry run)"}: ${demoHours.length} demo hours, ${dailies.length} daily summaries without genuine hours, ` +
      Object.entries(events).map(([m, l]) => `${l.length} ${m}`).join(", "));
    if (yes) {
      for (const h of demoHours) await db.remove("HourlyAggregate", h.id);
      for (const d of dailies) await db.remove("DailyAggregate", d.id);
      for (const [m, l] of Object.entries(events)) for (const e of l) await db.remove(m, e.id);
      console.log("removed");
    }
  } else if (cmd === "relabel") {
    const { localHour } = await import("../src/aggregates.js");
    const demoHourKeys = new Set((await db.scan("TrafficSnapshot", { expr: "intersectionId, windowEnd, workerId" }))
      .filter(isDemoItem).map((s) => `${s.intersectionId}_${localHour(Date.parse(s.windowEnd)).key}`));
    const hourly = await db.scan("HourlyAggregate", { expr: "id, #s", names: { "#s": "source" } });
    let labelled = 0;
    for (const h of hourly.filter((x) => !x.source)) {
      h.source = demoHourKeys.has(h.id) ? "demo-live" : "worker";
      await db.update("HourlyAggregate", h.id, { source: h.source });
      labelled += 1;
    }
    const demoByDay = {};
    for (const h of hourly) if (isDemoItem(h)) demoByDay[h.id.slice(0, 16)] = (demoByDay[h.id.slice(0, 16)] || 0) + 1;
    const dailies = (await db.scan("DailyAggregate", { expr: "id, demoHours" })).filter((d) => d.demoHours == null);
    for (const d of dailies) await db.update("DailyAggregate", d.id, { demoHours: demoByDay[d.id] || 0 });
    console.log(`relabel: ${labelled} hours labelled, demoHours set on ${dailies.length} daily summaries`);
  } else {
    console.error("usage: node scripts/demo-data.js status | seed [--days 90] | reset | remove [--yes] | relabel");
    process.exit(1);
  }
  process.exit(0);
}

if (process.argv[1]?.endsWith("demo-data.js")) await main();

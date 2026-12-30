// TID20 (HR-01): seven days of snapshots written through the ingest path; hourly report totals equal their sum.
import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { firestoreStore } from "../src/store.js";
import { firestoreTrafficStore } from "../src/trafficStore.js";
import { syntheticSnapshots } from "../scripts/seed-history.js";
import { auth, client, createUser, db, resetEmulators } from "./emulator.js";

const app = createApp({ deps: { auth, store: firestoreStore(db), traffic: firestoreTrafficStore(db) } });
const END = Date.parse("2026-12-30T12:00:00Z");
let snaps, token;

beforeAll(async () => {
  await resetEmulators();
  snaps = syntheticSnapshots("INT-001", 7, END);
  const traffic = firestoreTrafficStore(db);
  // Sequential, as the worker sends them: six snapshots per hour share one hourlyAggregates document, so parallel
  // transactions would only contend and retry.
  for (const s of snaps) await traffic.applySnapshot(s, { workerId: "seed-history", bootId: "t20" });
  const u = await createUser("reporter01", "REPORTER");
  const c = client("hr01");
  await c.signIn(u.email);
  token = await c.token();
  await c.close();
}, 300_000);

describe("TID20 - hourly totals equal the sum of the seeded snapshots", () => {
  it("over 7 days: total vehicles, per-hour totals and per-class totals match", async () => {
    const from = new Date(END - 7 * 86_400_000).toISOString();
    const res = await request(app).get(`/api/reports/hourly?intersectionId=INT-001&from=${from}&to=${new Date(END + 1).toISOString()}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    const sum = (arr, f) => arr.reduce((t, x) => t + f(x), 0);
    expect(res.body.totals.vehicles).toBe(sum(snaps, (s) => s.vehicles));
    expect(res.body.rows.length).toBeGreaterThanOrEqual(168);
    const byHour = {};
    for (const s of snaps) {
      const t = Date.parse(s.windowEnd);
      const key = new Date(Math.floor((t + 5 * 3_600_000) / 3_600_000) * 3_600_000 - 5 * 3_600_000).toISOString();
      byHour[key] = (byHour[key] || 0) + s.vehicles;
    }
    for (const row of res.body.rows) expect(row.vehicles).toBe(byHour[row.hourStart]);
    expect(sum(res.body.rows, (r) => r.classCounts.car)).toBe(sum(snaps, (s) => s.classCounts.car));
  });
});

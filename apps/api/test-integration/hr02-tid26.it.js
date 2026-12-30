// TID26 (HR-02): four weeks of hourly aggregates for two intersections. The heat map has a 7 x 24 grid whose
// values equal the hourly-aggregate averages, the intersection filter works, and the daily cron builds
// dailyAggregates (idempotent) that the daily report returns.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { Timestamp } from "firebase-admin/firestore";
import { createApp } from "../src/app.js";
import { firestoreStore } from "../src/store.js";
import { localHour } from "../src/trafficStore.js";
import { auth, client, createUser, db, resetEmulators } from "./emulator.js";

const H = 3_600_000;
const START = Date.parse("2026-11-30T19:00:00.000Z");          // Tue 1 Dec 2026 00:00 PKT
const HOURS = 28 * 24;
const CRON = "emulator-cron-secret";
const app = createApp({ deps: { auth, store: firestoreStore(db), cronSecret: CRON } });
const vehicles = (id, i) => (id === "INT-001" ? 100 + (i % 24) * 3 + (i % 7) : 20 + (i % 5));   // deterministic
let reporter;

beforeAll(async () => {
  await resetEmulators();
  await db.collection("intersections").doc("INT-001").set({ name: "Akbar Chowk" });
  await db.collection("intersections").doc("INT-002").set({ name: "Kalma Chowk" });
  const r = await createUser("reporter01", "REPORTER");
  reporter = client("tid26");
  await reporter.signIn(r.email);
  for (const id of ["INT-001", "INT-002"]) {
    for (let chunk = 0; chunk < HOURS; chunk += 400) {
      const batch = db.batch();
      for (let i = chunk; i < Math.min(HOURS, chunk + 400); i++) {
        const lh = localHour(START + i * H);
        batch.set(db.collection("hourlyAggregates").doc(`${id}_${lh.key}`), { intersectionId: id, hourStart: Timestamp.fromMillis(lh.hourStartMs),
          weekday: lh.weekday, hour: lh.hour, vehicles: vehicles(id, i), classCounts: { car: vehicles(id, i) }, sumDensity: 1, samples: 2, maxQueue: 3 });
      }
      await batch.commit();
    }
  }
});
afterAll(async () => { await reporter?.close(); });

const get = async (path) => request(app).get(`/api/reports/${path}`).set("Authorization", `Bearer ${await reporter.token()}`);
const range = (id) => `intersectionId=${id}&from=${new Date(START).toISOString()}&to=${new Date(START + HOURS * H).toISOString()}`;

describe("TID26 - peak-hour heat map with intersection filter", () => {
  it("7 x 24 grid; every cell equals the mean of its 4 hourly aggregates", async () => {
    for (const id of ["INT-001", "INT-002"]) {
      const res = await get(`heatmap?${range(id)}`);
      expect(res.status).toBe(200);
      expect(res.body.hours).toBe(HOURS);
      expect(res.body.cells).toHaveLength(7);
      const expected = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => []));
      for (let i = 0; i < HOURS; i++) {
        const lh = localHour(START + i * H);
        expected[lh.weekday][lh.hour].push(vehicles(id, i));
      }
      for (let d = 0; d < 7; d++) {
        expect(res.body.cells[d]).toHaveLength(24);
        for (let h = 0; h < 24; h++) {
          const xs = expected[d][h];
          expect(res.body.cells[d][h]).toEqual({ mean: Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10, n: 4 });
        }
      }
    }
    const a = (await get(`heatmap?${range("INT-001")}`)).body;
    const b = (await get(`heatmap?${range("INT-002")}`)).body;
    expect(a.max).toBeGreaterThan(b.max);                              // the filter selects the intersection's data
  });

  it("daily cron builds 24-hour totals from the hourly documents; re-running is idempotent", async () => {
    const day = "2026-12-10";
    const unauth = await request(app).get(`/api/cron/daily-aggregates?date=${day}`);
    expect(unauth.status).toBe(401);
    const call = () => request(app).get(`/api/cron/daily-aggregates?date=${day}`).set("Authorization", `Bearer ${CRON}`);
    expect((await call()).body.built).toEqual(["INT-001_20261210", "INT-002_20261210"]);
    await call();
    const doc = (await db.collection("dailyAggregates").doc("INT-001_20261210").get()).data();
    const first = (Date.parse("2026-12-09T19:00:00.000Z") - START) / H;
    const hourly = Array.from({ length: 24 }, (_, k) => vehicles("INT-001", first + k));
    expect(doc.hourly).toEqual(hourly);
    expect(doc.vehicles).toBe(hourly.reduce((s, x) => s + x, 0));
    expect(doc.hoursWithData).toBe(24);
    expect((await db.collection("dailyAggregates").get()).size).toBe(2);
    const daily = await get(`daily?intersectionId=INT-001&from=2026-12-09T19:00:00.000Z&to=2026-12-10T19:00:00.000Z`);
    expect(daily.body.rows).toEqual([expect.objectContaining({ date: "20261210", vehicles: doc.vehicles, hourly })]);
  });
});

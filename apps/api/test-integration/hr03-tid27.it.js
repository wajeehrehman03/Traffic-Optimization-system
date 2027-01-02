// TID27 (HR-03): 60 days of hourly aggregates; daily aggregates built by the cron route. PDF and CSV exports for
// 30-day and 60-day ranges are generated well inside the 300 s function limit, contain exactly the selected range,
// and their totals equal the sum of the aggregate documents (Algorithm 10 formula).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { PDFDocument } from "pdf-lib";
import { Timestamp } from "firebase-admin/firestore";
import { createApp } from "../src/app.js";
import { firestoreStore } from "../src/store.js";
import { localHour } from "../src/trafficStore.js";
import { auth, client, createUser, db, resetEmulators } from "./emulator.js";

const H = 3_600_000;
const DAY = 24 * H;
const START = Date.parse("2026-10-31T19:00:00.000Z");          // 1 Nov 2026 00:00 PKT
const CRON = "emulator-cron-secret";
const app = createApp({ deps: { auth, store: firestoreStore(db), cronSecret: CRON } });
const vehicles = (i) => 50 + (i % 24) * 4 + (i % 11);
let reporter, uid;
const timings = [];

beforeAll(async () => {
  await resetEmulators();
  await db.collection("intersections").doc("INT-001").set({ name: "Akbar Chowk" });
  const r = await createUser("reporter01", "REPORTER");
  uid = r.uid;
  reporter = client("tid27");
  await reporter.signIn(r.email);
  for (let chunk = 0; chunk < 60 * 24; chunk += 400) {
    const batch = db.batch();
    for (let i = chunk; i < Math.min(60 * 24, chunk + 400); i++) {
      const lh = localHour(START + i * H);
      batch.set(db.collection("hourlyAggregates").doc(`INT-001_${lh.key}`), { intersectionId: "INT-001", hourStart: Timestamp.fromMillis(lh.hourStartMs),
        weekday: lh.weekday, hour: lh.hour, vehicles: vehicles(i), classCounts: { car: vehicles(i) - 5, bus: 5 }, sumDensity: 2, samples: 4, maxQueue: i % 12 });
    }
    await batch.commit();
  }
  for (let d = 0; d < 60; d++) {
    const day = new Date(START + d * DAY + 5 * H).toISOString().slice(0, 10);
    const res = await request(app).get(`/api/cron/daily-aggregates?date=${day}`).set("Authorization", `Bearer ${CRON}`);
    expect(res.status).toBe(200);
  }
}, 120_000);
afterAll(async () => { await reporter?.close(); console.log(`TID27 generation times: ${timings.join("; ")}`); });

const sum = (fromH, toH) => Array.from({ length: toH - fromH }, (_, k) => vehicles(fromH + k)).reduce((s, x) => s + x, 0);
async function exportFile(type, format, days) {
  const q = `type=${type}&format=${format}&intersectionId=INT-001&from=${new Date(START).toISOString()}&to=${new Date(START + days * DAY).toISOString()}`;
  const t0 = performance.now();
  const res = await request(app).get(`/api/reports/export?${q}`).set("Authorization", `Bearer ${await reporter.token()}`)
    .buffer(true).parse((r, cb) => { const parts = []; r.on("data", (c) => parts.push(c)); r.on("end", () => cb(null, Buffer.concat(parts))); });
  const ms = performance.now() - t0;
  timings.push(`${type} ${format} ${days} d: ${Math.round(ms)} ms, ${res.body.length} bytes`);
  expect(res.status).toBe(200);
  expect(ms).toBeLessThan(300_000);
  return res;
}

describe("TID27 - PDF and CSV report export", () => {
  it("DAILY CSV for 30 and 60 days: one row per day of the range, total = sum of hourly aggregates", async () => {
    for (const days of [30, 60]) {
      const lines = (await exportFile("DAILY", "csv", days)).body.toString("utf-8").trim().split("\n");
      expect(lines[1]).toContain(`Range 2026-11-01 00:00 to ${days === 30 ? "2026-12-01" : "2026-12-31"} 00:00 PKT`);
      const rows = lines.slice(4, -1).map((l) => l.split(","));                // 3 comment lines (title, range, data source) + header
      expect(rows).toHaveLength(days);
      expect(rows[0][0]).toBe("2026-11-01");
      expect(rows.at(-1)[0]).toBe(days === 30 ? "2026-11-30" : "2026-12-30");
      expect(rows.every((r) => r[2] === "24")).toBe(true);
      expect(Number(lines.at(-1).split(",")[1])).toBe(sum(0, days * 24));
    }
  });

  it("MONTHLY CSV (from dailyAggregates) and HOURLY CSV agree with the hourly documents", async () => {
    const monthly = (await exportFile("MONTHLY", "csv", 60)).body.toString("utf-8").trim().split("\n").slice(4, -1).map((l) => l.split(","));
    expect(monthly.map((r) => [r[0], r[1]])).toEqual([["2026-11", "30"], ["2026-12", "30"]]);
    expect(Number(monthly[0][2])).toBe(sum(0, 30 * 24));
    expect(Number(monthly[1][2])).toBe(sum(30 * 24, 60 * 24));
    const hourly = (await exportFile("HOURLY", "csv", 30)).body.toString("utf-8").trim().split("\n");
    expect(hourly.length - 5).toBe(30 * 24);                                   // 3 comment lines + header + total
  });

  it("PDF for 30 and 60 days is a valid document covering the range; each export is recorded", async () => {
    for (const days of [30, 60]) {
      const res = await exportFile("DAILY", "pdf", days);
      expect(res.headers["content-type"]).toBe("application/pdf");
      expect(res.headers["x-rows"]).toBe(String(days));
      const doc = await PDFDocument.load(res.body);
      expect(doc.getTitle()).toBe("Daily report - INT-001 Akbar Chowk");
      expect(doc.getPageCount()).toBeGreaterThanOrEqual(days === 60 ? 2 : 1);
    }
    const records = (await db.collection("reports").where("requestedBy", "==", uid).get()).docs.map((d) => d.data());
    expect(records.length).toBe(timings.length);
    expect(records.every((r) => r.status === "READY" && r.sizeBytes > 0 && r.storagePath === null)).toBe(true);
  });
});

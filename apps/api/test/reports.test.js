import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { parseRange, toCsv, toRow } from "../src/routes/reports.js";

const auth = { async verifyIdToken(token) { const [uid, role] = token.split(":"); return { uid, role }; } };
const H = (iso, vehicles, sumDensity, samples, maxQueue) => ({ hourStartMs: Date.parse(iso), vehicles, sumDensity, samples, maxQueue,
  classCounts: { car: vehicles - 2, bus: 2 } });
let app, calls, store;
beforeEach(() => {
  calls = [];
  store = { async hourlyAggregates(id, f, t) { calls.push([id, f, t]); return [H("2026-12-30T05:00:00Z", 40, 3, 6, 4), H("2026-12-30T06:00:00Z", 60, 4.2, 6, 7)]; } };
  app = createApp({ deps: { auth, store } });
});
const get = (path, token = "rep1:REPORTER") => request(app).get(path).set("Authorization", `Bearer ${token}`);
const Q = "intersectionId=INT-001&from=2026-12-30T00:00:00Z&to=2026-12-31T00:00:00Z";

describe("hourly report (HR-01)", () => {
  it("returns hourly rows with mean density and totals for any role", async () => {
    const res = await get(`/api/reports/hourly?${Q}`);
    expect(res.status).toBe(200);
    expect(res.body.rows[0]).toEqual({ hourStart: "2026-12-30T05:00:00.000Z", vehicles: 40, meanDensity: 0.5, maxQueue: 4, samples: 6,
      classCounts: { car: 38, motorcycle: 0, bus: 2, truck: 0, autoRickshaw: 0 } });
    expect(res.body.totals).toEqual({ vehicles: 100, hours: 2 });
    expect(calls[0]).toEqual(["INT-001", Date.parse("2026-12-30T00:00:00Z"), Date.parse("2026-12-31T00:00:00Z")]);
  });
  it("exports CSV", async () => {
    const res = await get(`/api/reports/hourly.csv?${Q}`);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
    expect(res.text.split("\n")[0]).toBe("intersectionId,hourStartUtc,vehicles,meanDensity,maxQueue,car,motorcycle,bus,truck,autoRickshaw");
    expect(res.text.split("\n")[2]).toBe("INT-001,2026-12-30T06:00:00.000Z,60,0.7,7,58,0,2,0,0");
  });
  it.each([
    ["intersectionId=X&from=2026-12-30&to=2026-12-31", "invalid_intersection"],
    ["intersectionId=INT-001&from=2026-12-31&to=2026-12-30", "invalid_range"],
    ["intersectionId=INT-001&from=2026-11-01&to=2026-12-30", "range_too_long"],
  ])("rejects %s", async (q, error) => {
    const res = await get(`/api/reports/hourly?${q}`);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(error);
  });
  it("requires sign-in", async () => {
    expect((await request(app).get(`/api/reports/hourly?${Q}`)).status).toBe(401);
  });
  it("helpers", () => {
    expect(parseRange({ intersectionId: "INT-001", from: "2026-12-01", to: "2027-01-01" }).error).toBeUndefined();
    expect(toRow({ hourStartMs: 0, samples: 0 }).meanDensity).toBe(0);
    expect(toCsv("INT-001", []).trim().split("\n")).toHaveLength(1);
  });
});

describe("heat map and daily rows (HR-02)", () => {
  const range = "intersectionId=INT-001&from=2026-12-01T19:00:00.000Z&to=2026-12-29T19:00:00.000Z";
  it("returns a 7 x 24 grid of mean vehicles from hourly aggregates, for every role", async () => {
    store.hourlyAggregates = async () => [{ weekday: 2, hour: 9, vehicles: 40 }, { weekday: 2, hour: 9, vehicles: 60 }];
    const res = await request(app).get(`/api/reports/heatmap?${range}`).set("Authorization", "Bearer r1:REPORTER");
    expect(res.status).toBe(200);
    expect(res.body.cells[2][9]).toEqual({ mean: 50, n: 2 });
    expect(res.body).toMatchObject({ hours: 2, max: 50, intersectionId: "INT-001" });
    expect((await request(app).get("/api/reports/heatmap?intersectionId=INT-001").set("Authorization", "Bearer r1:REPORTER")).status).toBe(400);
  });
  it("lists daily aggregates", async () => {
    store.dailyAggregates = async () => [{ dateKey: "20261202", vehicles: 900, classCounts: { car: 900 }, hourly: Array(24).fill(1), maxQueue: 4, anomalies: 1, emergencies: 0 }];
    const res = await request(app).get(`/api/reports/daily?${range}`).set("Authorization", "Bearer r1:REPORTER");
    expect(res.body.rows).toEqual([{ date: "20261202", vehicles: 900, classCounts: { car: 900 }, hourly: Array(24).fill(1), maxQueue: 4, anomalies: 1, emergencies: 0 }]);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

const NOW = Date.parse("2026-12-31T01:00:00Z");              // 06:00 PKT on 31 Dec
let store, app, built;
beforeEach(() => {
  built = [];
  store = {
    async listIntersectionIds() { return ["INT-001", "INT-002"]; },
    async dailyExists(ids) { return new Set(ids.filter((id) => id.endsWith("20261227"))); },
    async hourlyAggregates(id, from) { return [{ hourStartMs: from + 3_600_000, vehicles: 12, classCounts: { car: 12 } }]; },
    async countEvents() { return { anomalies: 2, emergencies: 0 }; },
    async setDaily(doc) { built.push(doc); },
  };
  app = createApp({ deps: { auth: {}, store, cronSecret: "cron-test-secret" } });
});
const call = (path, secret = "cron-test-secret") => request(app).get(`/api/cron/${path}`).set("Authorization", `Bearer ${secret}`);

describe("daily aggregates cron (HR-02)", () => {
  it("accepts only the CRON_SECRET", async () => {
    expect((await call("daily-aggregates", "wrong")).status).toBe(401);
    expect((await request(app).get("/api/cron/daily-aggregates")).status).toBe(401);
    const unset = createApp({ deps: { auth: {}, store, cronSecret: "" } });
    expect((await request(unset).get("/api/cron/daily-aggregates")).status).toBe(503);
  });

  it("builds yesterday and back-fills missing days of the last 7 for every intersection", async () => {
    const realNow = Date.now;
    Date.now = () => NOW;
    try {
      const res = await call("daily-aggregates");
      expect(res.status).toBe(200);
      expect(res.body.days).toEqual(["20261230", "20261229", "20261228", "20261227", "20261226", "20261225", "20261224"]);
      expect(res.body.built).toHaveLength(12);                     // 7 days x 2, minus the 2 existing for 27 Dec
      expect(res.body.built).not.toContain("INT-001_20261227");
      expect(built[0]).toMatchObject({ intersectionId: "INT-001", dateKey: "20261230", vehicles: 12, anomalies: 2 });
      expect(built[0].hourly[1]).toBe(12);
    } finally {
      Date.now = realNow;
    }
  });

  it("?date rebuilds one past day; future or malformed dates are refused", async () => {
    const res = await call("daily-aggregates?date=2026-12-01");
    expect(res.body.built).toEqual(["INT-001_20261201", "INT-002_20261201"]);
    expect((await call("daily-aggregates?date=2999-01-01")).status).toBe(400);
    expect((await call("daily-aggregates?date=yesterday")).status).toBe(400);
  });
});

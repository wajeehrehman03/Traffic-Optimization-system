import { describe, expect, test } from "vitest";
import { newPassword, toItem } from "../scripts/migrate-to-aws.js";

const ts = (iso) => ({ toMillis: () => Date.parse(iso) });

describe("migrate-to-aws toItem (KAN-177)", () => {
  test("intersection: location flattened, unknown fields dropped, createdAt/updatedAt set", () => {
    const item = toItem("Intersection", "INT-001", { name: "Main", area: "Gulberg", location: { latitude: 31.5, longitude: 74.3 },
      links: [{ to: "INT-002" }], extra: 1 }, { now: "2027-01-02T00:00:00.000Z" });
    expect(item).toMatchObject({ id: "INT-001", __typename: "Intersection", name: "Main", lat: 31.5, lng: 74.3, links: [{ to: "INT-002" }],
      createdAt: "2027-01-02T00:00:00.000Z", updatedAt: "2027-01-02T00:00:00.000Z" });
    expect(item).not.toHaveProperty("extra");
    expect(item).not.toHaveProperty("location");
  });

  test("datetimes become ISO strings, expireAt epoch seconds, nested timestamps in JSON fields converted", () => {
    const item = toItem("TrafficState", "INT-001", { density: 0.4, capturedAt: ts("2026-12-31T10:00:00Z"),
      signal: { phase: "NS_GREEN", greenStart: ts("2026-12-31T09:59:30Z") } });
    expect(item.capturedAt).toBe("2026-12-31T10:00:00.000Z");
    expect(item.signal).toEqual({ phase: "NS_GREEN", greenStart: "2026-12-31T09:59:30.000Z" });
    const daily = toItem("DailyAggregate", "INT-001_20261230", { intersectionId: "INT-001", date: "2026-12-30", expireAt: ts("2028-12-30T00:00:00Z") });
    expect(daily.date).toBe("2026-12-30T00:00:00.000Z");
    expect(daily.expireAt).toBe(Date.parse("2028-12-30T00:00:00Z") / 1000);
  });

  test("alerts and signal events get the feed index key; old user ids map to Cognito subs", () => {
    const a = toItem("AnomalyAlert", "a1", { intersectionId: "INT-003", type: "CONGESTION", status: "ACKNOWLEDGED",
      detectedAt: ts("2026-12-30T08:00:00Z"), acknowledgedBy: "firebaseUid1" }, { uidMap: { firebaseUid1: "sub-1" } });
    expect(a).toMatchObject({ feed: "all", acknowledgedBy: "sub-1", detectedAt: "2026-12-30T08:00:00.000Z" });
    expect(toItem("SignalEvent", "s1", { intersectionId: "INT-001", ts: ts("2026-12-30T08:00:00Z") }).feed).toBe("all");
  });

  test("generated passwords meet the user pool policy", () => {
    const p = newPassword();
    expect(p.length).toBeGreaterThanOrEqual(8);
    expect(p).toMatch(/[a-z]/);
    expect(p).toMatch(/[0-9]/);
  });
});

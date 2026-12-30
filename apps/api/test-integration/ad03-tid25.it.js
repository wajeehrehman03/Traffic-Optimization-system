// TID25 (AD-03): anomaly history searched by date range, intersection and type through the real indexes and rules;
// paging returns every match once, and the CSV export equals the query result.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { Timestamp } from "firebase-admin/firestore";
import { app, client, createUser, db, resetEmulators } from "./emulator.js";

const DAY = 86_400_000;
const T0 = Date.parse("2026-12-01T00:00:00.000Z");
let reporter;
const seeded = [];

beforeAll(async () => {
  await resetEmulators();
  const r = await createUser("reporter01", "REPORTER");
  reporter = client("tid25");
  await reporter.signIn(r.email);
  const batch = db.batch();
  for (let i = 0; i < 60; i++) {                     // 60 alerts over 30 days, 3 intersections, 4 types
    const a = { intersectionId: `INT-00${(i % 3) + 1}`, intersectionName: `Junction ${(i % 3) + 1}`, laneId: "N1", cameraId: null,
      type: ["CONGESTION", "BREAKDOWN", "ACCIDENT", "DATA_QUALITY"][i % 4], rule: "robust_z", severity: "MEDIUM",
      status: i % 2 ? "RESOLVED" : "ACTIVE", detectedAt: Timestamp.fromMillis(T0 + i * DAY / 2), acknowledgedBy: null,
      acknowledgedAt: null, resolvedBy: i % 2 ? "op1" : null, resolvedAt: i % 2 ? Timestamp.fromMillis(T0 + i * DAY / 2 + 600_000) : null };
    seeded.push({ id: `al-${String(i).padStart(2, "0")}`, ...a });
    batch.set(db.collection("anomalyAlerts").doc(`al-${String(i).padStart(2, "0")}`), a);
  }
  await batch.commit();
});
afterAll(async () => { await reporter?.close(); });

const get = async (path) => request(app).get(`/api/anomalies${path}`).set("Authorization", `Bearer ${await reporter.token()}`);
const iso = (ms) => new Date(ms).toISOString();

async function allPages(query) {
  const rows = [];
  let cursor = null;
  do {
    const res = await get(`?${query}&limit=7${cursor ? `&cursor=${cursor}` : ""}`);
    expect(res.status).toBe(200);
    rows.push(...res.body.rows);
    cursor = res.body.nextCursor;
  } while (cursor);
  return rows;
}

describe("TID25 - anomaly history search and CSV export", () => {
  it("date range + intersection filter returns exactly the matching alerts, newest first, across pages", async () => {
    const from = T0 + 5 * DAY;
    const to = T0 + 20 * DAY;
    const query = `intersectionId=INT-002&from=${iso(from)}&to=${iso(to)}`;
    const rows = await allPages(query);
    const expected = seeded.filter((a) => a.intersectionId === "INT-002" && a.detectedAt.toMillis() >= from && a.detectedAt.toMillis() < to)
      .sort((a, b) => b.detectedAt.toMillis() - a.detectedAt.toMillis()).map((a) => a.id);
    expect(expected.length).toBeGreaterThan(7);                       // more than one page
    expect(rows.map((r) => r.id)).toEqual(expected);

    const typed = await allPages(`type=BREAKDOWN&from=${iso(T0)}&to=${iso(T0 + 30 * DAY)}`);
    expect(typed.map((r) => r.id).sort()).toEqual(seeded.filter((a) => a.type === "BREAKDOWN").map((a) => a.id).sort());
    const both = await allPages(`intersectionId=INT-001&type=CONGESTION&from=${iso(T0)}&to=${iso(T0 + 30 * DAY)}`);
    expect(both.every((r) => r.intersectionId === "INT-001" && r.type === "CONGESTION")).toBe(true);
    expect(both.length).toBe(seeded.filter((a) => a.intersectionId === "INT-001" && a.type === "CONGESTION").length);
  });

  it("the CSV equals the query result (same rows, same order, same values)", async () => {
    const query = `intersectionId=INT-002&from=${iso(T0 + 5 * DAY)}&to=${iso(T0 + 20 * DAY)}`;
    const rows = await allPages(query);
    const res = await get(`/export.csv?${query}`);
    expect(res.status).toBe(200);
    const [header, ...lines] = res.text.trim().split("\n");
    const cols = header.split(",");
    expect(lines).toHaveLength(rows.length);
    expect(res.headers["x-rows"]).toBe(String(rows.length));
    lines.forEach((line, i) => {
      const values = Object.fromEntries(line.split(",").map((v, k) => [cols[k], v]));
      for (const c of cols) expect(values[c]).toBe(rows[i][c] === null ? "" : String(rows[i][c]));
    });
  });

  it("all-intersection search and the 31-day limit", async () => {
    const rows = await allPages(`from=${iso(T0)}&to=${iso(T0 + 30 * DAY)}`);
    expect(rows).toHaveLength(60);
    expect((await get(`?from=${iso(T0)}&to=${iso(T0 + 40 * DAY)}`)).body.error).toBe("range_too_long");
  });
});

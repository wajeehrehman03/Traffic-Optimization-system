import { describe, expect, it } from "vitest";
import { decode, timestamp } from "../src/amplifyData.js";
import { amplifyStore, amplifyTrafficStore } from "../src/amplifyStore.js";

// In-memory stand-in for the amplifyData layer: stores GraphQL-shaped items (ISO datetimes), applies AppSync-style
// conditions (create fails on an existing id, update fails on a missing id or a false condition) and index queries.
const INDEXES = {
  hourlyByIntersection: ["intersectionId", "hourStart"], dailyByIntersection: ["intersectionId", "date"],
  alertsByIntersection: ["intersectionId", "detectedAt"], alertsByType: ["type", "detectedAt"], alertsByTime: ["feed", "detectedAt"],
  emergenciesByIntersection: ["intersectionId", "createdAt"], commandsByIntersection: ["intersectionId", "createdAt"], reportsByUser: ["requestedBy", "createdAt"],
};
const isoOf = (v) => (v == null ? v : typeof v === "number" ? new Date(v).toISOString() : v);
function fakeDb() {
  const t = {};
  const table = (m) => (t[m] ??= new Map());
  const test = (item, cond) => {
    if (!cond) return true;
    if (cond.or) return cond.or.some((c) => test(item, c));
    return Object.entries(cond).every(([f, c]) => (c.eq !== undefined ? item[f] === c.eq : c.ne !== undefined ? item[f] !== c.ne
      : c.gt !== undefined ? item[f] > c.gt : true));
  };
  const norm = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, typeof v === "number" && /At$|^(ts|date|hourStart|windowEnd|validUntil|rangeStart|rangeEnd)$/.test(k) && k !== "expireAt" ? isoOf(v) : v]));
  return {
    t,
    async get(m, id) { const i = table(m).get(id); return i ? decode(m, JSON.parse(JSON.stringify(i))) : null; },
    async create(m, obj, cond) {
      if (table(m).has(obj.id) || (cond && !test({}, cond))) return false;
      table(m).set(obj.id, norm(obj)); return true;
    },
    async update(m, obj, cond) {
      const cur = table(m).get(obj.id);
      if (!cur || !test(cur, cond)) return false;
      table(m).set(obj.id, { ...cur, ...norm(obj) }); return true;
    },
    async put(m, obj) { return (await this.create(m, obj)) || this.update(m, obj); },
    async remove(m, id) { table(m).delete(id); },
    async query(m, q, args, { max = 1e9, sortDirection = "ASC", filter } = {}) {
      const [pk, sk] = INDEXES[q];
      const [lo, hi] = args[sk]?.value?.between || ["", "￿"];
      let items = [...table(m).values()].filter((i) => i[pk] === (args[pk].value ?? args[pk]) && i[sk] >= lo && i[sk] <= hi && test(i, filter));
      items.sort((a, b) => (a[sk] < b[sk] ? -1 : 1));
      if (sortDirection === "DESC") items.reverse();
      return { items: items.slice(0, max).map((i) => decode(m, JSON.parse(JSON.stringify(i)))) };
    },
    async list(m, { filter } = {}) { return [...table(m).values()].filter((i) => test(i, filter)).map((i) => decode(m, JSON.parse(JSON.stringify(i)))); },
  };
}

const T0 = Date.parse("2027-01-01T05:00:00Z");
const meta = { workerId: "w1", bootId: "b1" };

describe("Amplify traffic store (KAN-174)", () => {
  it("state: stale sequence numbers of the same run are ignored; a new run starts again", async () => {
    const db = fakeDb();
    const tr = amplifyTrafficStore(db);
    const lanes = (d) => ({ N1: { count: 2, density: d, queue: 0 } });
    expect(await tr.applyState({ intersectionId: "INT-001", seq: 2, lanes: lanes(0.8) }, meta)).toEqual({ duplicate: false });
    expect(await tr.applyState({ intersectionId: "INT-001", seq: 1, lanes: lanes(0.1) }, meta)).toEqual({ duplicate: true });
    expect((await db.get("TrafficState", "INT-001")).density).toBe(0.8);
    expect(await tr.applyState({ intersectionId: "INT-001", seq: 1, lanes: lanes(0.1) }, { ...meta, bootId: "b2" })).toEqual({ duplicate: false });
  });

  it("signals: one event per sequence number, live signal state with ISO countdown end; extension moves it", async () => {
    const db = fakeDb();
    const tr = amplifyTrafficStore(db);
    const e = { intersectionId: "INT-001", seq: 5, ts: new Date(T0).toISOString(), oldPhase: "NS", newPhase: "EW", source: "ADAPTIVE", reason: "r", greenSec: 30, yellowSec: 3, allRedSec: 2 };
    expect(await tr.applySignal(e, meta)).toEqual({ duplicate: false });
    expect(await tr.applySignal(e, meta)).toEqual({ duplicate: true });
    const sig = (await db.get("TrafficState", "INT-001")).signal;
    expect(sig).toMatchObject({ phase: "EW", mode: "ADAPTIVE", greenEndsAt: new Date(T0 + 30_000).toISOString() });
    expect(await tr.extendGreen({ intersectionId: "INT-001", ts: e.ts, newPhase: "EW", greenSec: 45 })).toEqual({ duplicate: false });
    expect((await db.get("TrafficState", "INT-001")).signal.greenEndsAt).toBe(new Date(T0 + 45_000).toISOString());
    expect(db.t.SignalEvent.size).toBe(1);
    expect([...db.t.SignalEvent.values()][0]).toMatchObject({ feed: "all", newPhase: "EW" });
  });

  it("snapshots are applied once and summed into the local hour", async () => {
    const db = fakeDb();
    const tr = amplifyTrafficStore(db);
    const snap = (seq, vehicles) => ({ intersectionId: "INT-001", seq, windowEnd: new Date(T0 + seq * 60_000).toISOString(),
      lanes: { N1: { count: vehicles, avgDensity: 0.4, maxQueue: seq } }, classCounts: { car: vehicles }, vehicles });
    await tr.applySnapshot(snap(1, 5), meta);
    await tr.applySnapshot(snap(2, 7), meta);
    expect(await tr.applySnapshot(snap(2, 7), meta)).toEqual({ duplicate: true });
    const [h] = [...db.t.HourlyAggregate.values()];
    expect(h).toMatchObject({ vehicles: 12, samples: 2, maxQueue: 2, classCounts: JSON.parse(JSON.stringify({ car: 12 })) });
  });

  it("emergencies and anomalies: created once, upgraded only upwards, never after resolution", async () => {
    const db = fakeDb();
    const tr = amplifyTrafficStore(db);
    await db.create("Intersection", { id: "INT-001", name: "Akbar Chowk" });
    const em = { key: "k", cameraId: "CAM-001-N", intersectionId: "INT-001", approach: "W", label: "ambulance", confidence: 0.8, detectedAt: new Date(T0).toISOString() };
    expect((await tr.createEmergency(em, meta)).duplicate).toBe(false);
    expect((await tr.createEmergency(em, meta)).duplicate).toBe(true);
    const a = { key: "a1", intersectionId: "INT-001", laneId: "N1", type: "CONGESTION", rule: "robust_z", severity: "MEDIUM", detectedAt: new Date(T0).toISOString(), details: { z: 4.1 } };
    expect(await tr.upsertAnomaly(a, meta)).toEqual({ written: true });
    expect(await tr.upsertAnomaly({ ...a, severity: "LOW" }, meta)).toEqual({ written: false });
    expect(await tr.upsertAnomaly({ ...a, severity: "HIGH", rule: "queue_growth", details: { queue: 7 } }, meta)).toEqual({ written: true });
    const stored = await db.get("AnomalyAlert", "w1_b1_a1");
    expect(stored).toMatchObject({ intersectionName: "Akbar Chowk", severity: "HIGH", status: "ACTIVE", details: { z: 4.1, queue: 7 }, feed: "all" });
  });

  it("commands are delivered once; expired ones are marked EXPIRED", async () => {
    const db = fakeDb();
    const st = amplifyStore(db, { now: () => T0 });
    const tr = amplifyTrafficStore(db, { now: () => T0 });
    const live = await st.createCommand({ intersectionId: "INT-001", type: "OVERRIDE", status: "PENDING", createdBy: "op1", payload: { phase: "EW" }, createdAtMs: T0 - 1000, validUntilMs: T0 + 60_000 });
    const old = await st.createCommand({ intersectionId: "INT-001", type: "OVERRIDE", status: "PENDING", createdBy: "op1", payload: {}, createdAtMs: T0 - 120_000, validUntilMs: T0 - 60_000 });
    expect(await tr.takeCommands(["INT-001"])).toEqual([{ id: live, intersectionId: "INT-001", type: "OVERRIDE", payload: { phase: "EW" }, createdBy: "op1" }]);
    expect(await tr.takeCommands(["INT-001"])).toEqual([]);
    expect((await db.get("SignalCommand", old)).status).toBe("EXPIRED");
    expect(await tr.recordCommandResult({ id: live, status: "APPLIED" })).toBe(true);
    expect(await tr.recordCommandResult({ id: "missing", status: "APPLIED" })).toBe(false);
  });
});

describe("Amplify store (KAN-174)", () => {
  it("route confirmation is atomic on the status and creates exactly one CORRIDOR command", async () => {
    const db = fakeDb();
    const st = amplifyStore(db, { now: () => T0 });
    await db.create("EmergencyEvent", { id: "ev1", intersectionId: "INT-001", status: "PENDING_ROUTE", createdAt: T0 });
    const command = { intersectionId: "INT-001", type: "CORRIDOR", status: "PENDING", createdBy: "op1", payload: { eventId: "ev1" }, createdAtMs: T0, validUntilMs: T0 + 60_000 };
    const id = await st.confirmEmergencyRoute("ev1", { route: [{ intersectionId: "INT-001", phase: "EW" }], uid: "op1", nowMs: T0, command });
    expect(id).toBeTruthy();
    expect(await st.confirmEmergencyRoute("ev1", { route: [], uid: "op2", nowMs: T0, command })).toBeNull();
    expect(await db.get("EmergencyEvent", "ev1")).toMatchObject({ status: "ROUTE_CONFIRMED", confirmedBy: "op1", commandId: id });
    expect(db.t.SignalCommand.size).toBe(1);
    expect(await st.setEmergencyStatus("ev1", ["ROUTE_CONFIRMED", "ACTIVE"], "CANCELLED", { cancelledBy: "op1" })).toBe(true);
    expect(await st.setEmergencyStatus("ev1", ["PENDING_ROUTE"], "REJECTED")).toBe(false);
    expect(await st.setEmergencyStatus("nope", ["PENDING_ROUTE"], "REJECTED")).toBeNull();
  });

  it("alert transitions follow ACTIVE -> ACKNOWLEDGED -> RESOLVED with who and when", async () => {
    const db = fakeDb();
    const st = amplifyStore(db, { now: () => T0 });
    await db.create("AnomalyAlert", { id: "a1", intersectionId: "INT-001", type: "CONGESTION", status: "ACTIVE", detectedAt: T0 });
    expect(await st.transitionAnomaly("a1", ["ACTIVE"], "ACKNOWLEDGED", "op1")).toBe(true);
    expect(await st.transitionAnomaly("a1", ["ACTIVE"], "ACKNOWLEDGED", "op2")).toBe(false);
    expect(await st.transitionAnomaly("a1", ["ACTIVE", "ACKNOWLEDGED"], "RESOLVED", "op1", "cleared")).toBe(true);
    expect(await db.get("AnomalyAlert", "a1")).toMatchObject({ status: "RESOLVED", acknowledgedBy: "op1", resolvedBy: "op1", note: "cleared" });
    expect(await st.transitionAnomaly("zz", ["ACTIVE"], "RESOLVED", "op1")).toBeNull();
  });

  it("anomaly history: newest first, cursor = last id, filters by intersection / type", async () => {
    const db = fakeDb();
    const st = amplifyStore(db);
    for (let i = 0; i < 7; i++) {
      await db.create("AnomalyAlert", { id: `h${i}`, intersectionId: i % 2 ? "INT-002" : "INT-001", type: i % 3 ? "CONGESTION" : "BREAKDOWN",
        status: "RESOLVED", detectedAt: T0 - i * 60_000, feed: "all" });
    }
    const q = { fromMs: T0 - 86_400_000, toMs: T0 + 1, limit: 3 };
    const p1 = await st.anomalyHistory(q);
    expect(p1.rows.map((r) => r.id)).toEqual(["h0", "h1", "h2"]);
    const p2 = await st.anomalyHistory({ ...q, afterId: p1.nextCursor });
    expect(p2.rows.map((r) => r.id)).toEqual(["h3", "h4", "h5"]);
    expect((await st.anomalyHistory({ ...q, afterId: "h5" })).rows.map((r) => r.id)).toEqual(["h6"]);
    expect((await st.anomalyHistory({ ...q, intersectionId: "INT-002", limit: 10 })).rows.map((r) => r.id)).toEqual(["h1", "h3", "h5"]);
    expect((await st.anomalyHistory({ ...q, type: "BREAKDOWN", limit: 10 })).rows.map((r) => r.id)).toEqual(["h0", "h3", "h6"]);
    expect((await st.anomalyHistory({ ...q, intersectionId: "INT-001", type: "BREAKDOWN", limit: 10 })).rows.map((r) => r.id)).toEqual(["h0", "h6"]);
    expect(p1.rows[0].detectedAt.toMillis()).toBe(T0);
  });

  it("hourly and daily aggregates by range; daily upsert; counts for the daily job", async () => {
    const db = fakeDb();
    const st = amplifyStore(db, { now: () => T0 });
    for (let h = 0; h < 5; h++) await db.create("HourlyAggregate", { id: `INT-001_${h}`, intersectionId: "INT-001", hourStart: T0 + h * 3_600_000, vehicles: h });
    const hours = await st.hourlyAggregates("INT-001", T0 + 3_600_000, T0 + 4 * 3_600_000);
    expect(hours.map((x) => x.vehicles)).toEqual([1, 2, 3]);
    expect(hours[0].hourStartMs).toBe(T0 + 3_600_000);
    await st.setDaily({ intersectionId: "INT-001", dateKey: "20270101", dateMs: T0, vehicles: 9, hourly: [] });
    await st.setDaily({ intersectionId: "INT-001", dateKey: "20270101", dateMs: T0, vehicles: 10, hourly: [] });
    expect((await st.dailyAggregates("INT-001", T0 - 1, T0 + 1)).map((d) => [d.vehicles, d.dateMs])).toEqual([[10, T0]]);
    expect(await st.dailyExists(["INT-001_20270101", "INT-001_20270102"])).toEqual(new Set(["INT-001_20270101"]));
    await db.create("AnomalyAlert", { id: "x", intersectionId: "INT-001", type: "CONGESTION", status: "ACTIVE", detectedAt: T0 + 10 });
    expect(await st.countEvents("INT-001", T0, T0 + 3_600_000)).toEqual({ anomalies: 1, emergencies: 0 });
  });

  it("users, settings, reports and timestamps", async () => {
    const db = fakeDb();
    const st = amplifyStore(db, { now: () => T0 });
    await st.setUser("u1", { email: "a@b.c", displayName: "B", role: "OPERATOR", active: true, revokeTime: null });
    await st.setUser("u2", { email: "c@d.e", displayName: "A", role: "ADMIN", active: true, revokeTime: null });
    expect((await st.listUsers()).map((u) => u.uid)).toEqual(["u2", "u1"]);
    await st.updateUser("u1", { revokeTime: st.now() });
    expect((await st.getUser("u1")).revokeTime.toMillis()).toBe(T0);
    await st.updateSettings({ emergencyThreshold: 0.6 }, "adm");
    expect(await st.getSettings()).toMatchObject({ emergencyThreshold: 0.6, updatedBy: "adm" });
    await st.addReport({ type: "DAILY", format: "CSV", intersectionIds: ["INT-001"], rangeStartMs: T0, rangeEndMs: T0 + 1, requestedBy: "u1", createdAtMs: T0 - 1000, status: "READY" });
    expect(await st.countRecentReports("u1", T0 - 3_600_000)).toBe(1);
    expect(timestamp("2027-01-01T00:00:00.000Z").toDate().toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

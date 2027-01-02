// Amplify Data implementation of the two store interfaces used by the routes (KAN-174): `store` (users,
// intersections, cameras, commands, settings, reports, history, emergencies, alerts, audit) and `traffic`
// (worker uplinks). Same methods and return shapes as the former Firestore stores.
// Firestore transactions become AppSync conditional writes; the hourly totals use a read + conditional update
// loop (only one worker writes an intersection, so conflicts are rare and retried).
import { randomUUID } from "node:crypto";
import { densityColour } from "@tos/shared";
import { key, range, timestamp } from "./amplifyData.js";
import { hourSource, localHour, meanDensity } from "./aggregates.js";

const DAY_MS = 24 * 3600 * 1000;
const epoch = (ms) => Math.floor(ms / 1000);                       // DynamoDB TTL attribute (seconds)
const iso = (ms) => new Date(ms).toISOString();
const oneOf = (field, values) => (values.length === 1 ? { [field]: { eq: values[0] } } : { or: values.map((v) => ({ [field]: { eq: v } })) });
const withLocation = (i) => (i ? { ...i, location: i.lat != null ? { lat: i.lat, lng: i.lng } : null } : null);

export function amplifyStore(db, { now = () => Date.now() } = {}) {
  return {
    async getUser(uid) {
      const u = await db.get("UserProfile", uid);
      return u ? { ...u, uid } : null;
    },
    async listUsers(limit = 50) {
      const all = await db.list("UserProfile");
      return all.sort((a, b) => (a.displayName || "").localeCompare(b.displayName || "")).slice(0, limit).map((u) => ({ ...u, uid: u.id }));
    },
    async setUser(uid, data) {
      await db.put("UserProfile", { id: uid, ...data });
    },
    async updateUser(uid, data) {
      await db.put("UserProfile", { id: uid, ...data });
    },
    async getIntersection(id) {
      return withLocation(await db.get("Intersection", id));
    },
    async updateIntersection(id, data) {
      await db.update("Intersection", { id, ...data });
    },
    async getCamera(id) {
      return db.get("Camera", id);
    },
    async createCamera(id, data) {
      if (!(await db.create("Camera", { id, ...data }))) throw Object.assign(new Error("camera exists"), { code: 6 });
    },
    async setPreviewRequest(id, untilMs) {
      await db.update("Camera", { id, previewRequestedUntil: untilMs ? iso(untilMs) : null });
    },
    async deleteCamera(id) {
      await db.remove("Camera", id);
    },
    async createCommand({ createdAtMs, validUntilMs, ...data }) {
      const id = randomUUID();
      await db.create("SignalCommand", { id, ...data, createdAt: createdAtMs, validUntil: validUntilMs, deliveredAt: null, appliedAt: null,
        expireAt: epoch(createdAtMs + 30 * DAY_MS) });
      return id;
    },
    async getSettings() {
      return (await db.get("Setting", "system")) || {};
    },
    async updateSettings(change, uid) {
      await db.put("Setting", { id: "system", ...change, updatedBy: uid });
    },
    // Simulation record (KAN-196); datetimes come back Timestamp-like and are returned as epoch ms.
    async getSimulation() {
      const s = await db.get("Simulation", "demo");
      return s ? { ...s, startedAt: s.startedAt?.toMillis?.() ?? null, until: s.until?.toMillis?.() ?? null } : null;
    },
    async putSimulation(sim) {
      const { createdAt, updatedAt, ...rest } = sim;
      await db.put("Simulation", { ...rest, id: "demo" });
    },
    async hourlyAggregates(intersectionId, fromMs, toMs) {
      const { items } = await db.query("HourlyAggregate", "hourlyByIntersection", { intersectionId: key(intersectionId), hourStart: range(fromMs, toMs) });
      return items.map((h) => ({ ...h, hourStartMs: h.hourStart.toMillis() }));
    },
    async listIntersectionIds() {
      return (await db.list("Intersection")).map((i) => i.id).sort();
    },
    // Overview dashboard (KAN-194): current state of every junction, camera health and the newest signal changes.
    async listStates() {
      return (await db.list("TrafficState")).map((s) => ({ ...s, updatedAtMs: s.updatedAt ? Date.parse(s.updatedAt) : null }));
    },
    async listCameraHealth() {
      return (await db.list("Camera")).map((c) => ({ id: c.id, intersectionId: c.intersectionId, status: c.status, scheme: c.scheme,
        demoVideo: c.demoVideo || null, lastHeartbeatMs: c.lastHeartbeat?.toMillis?.() ?? null }));
    },
    async signalEventsBetween(fromMs, toMs) {
      return (await db.query("SignalEvent", "signalEventsByTime", { feed: key("all"), ts: range(fromMs, toMs) }, { max: 5000 })).items;
    },
    async countEvents(intersectionId, fromMs, toMs) {
      const [a, e] = await Promise.all([
        db.query("AnomalyAlert", "alertsByIntersection", { intersectionId: key(intersectionId), detectedAt: range(fromMs, toMs) }),
        db.query("EmergencyEvent", "emergenciesByIntersection", { intersectionId: key(intersectionId), createdAt: range(fromMs, toMs) }),
      ]);
      return { anomalies: a.items.length, emergencies: e.items.length };
    },
    async dailyExists(ids) {
      const found = await Promise.all(ids.map(async (id) => ((await db.get("DailyAggregate", id)) ? id : null)));
      return new Set(found.filter(Boolean));
    },
    async setDaily({ dateMs, ...doc }) {
      await db.put("DailyAggregate", { id: `${doc.intersectionId}_${doc.dateKey}`, ...doc, date: dateMs, builtAt: now(),
        expireAt: epoch(dateMs + 730 * DAY_MS) });
    },
    async dailyAggregates(intersectionId, fromMs, toMs, max = 31) {
      const { items } = await db.query("DailyAggregate", "dailyByIntersection", { intersectionId: key(intersectionId), date: range(fromMs, toMs) }, { max });
      return items.map((d) => ({ ...d, dateMs: d.date.toMillis() }));
    },
    async emergencyHistory(intersectionId, fromMs, toMs) {
      return (await db.query("EmergencyEvent", "emergenciesByIntersection", { intersectionId: key(intersectionId), createdAt: range(fromMs, toMs) })).items;
    },
    async countRecentReports(uid, sinceMs) {
      const { items } = await db.query("Report", "reportsByUser", { requestedBy: key(uid), createdAt: range(sinceMs, now() + DAY_MS) });
      return items.length;
    },
    async addReport({ createdAtMs, rangeStartMs, rangeEndMs, ...data }) {
      await db.create("Report", { id: randomUUID(), ...data, rangeStart: rangeStartMs, rangeEnd: rangeEndMs, createdAt: createdAtMs,
        expireAt: epoch(createdAtMs + 30 * DAY_MS) });
    },
    // Newest first; the cursor is the id of the last returned alert (the next page ends just before its time).
    async anomalyHistory({ intersectionId, type, fromMs, toMs, limit, afterId }) {
      let end = toMs;
      if (afterId) {
        const after = await db.get("AnomalyAlert", afterId);
        if (!after) return { rows: [], nextCursor: null };
        end = after.detectedAt.toMillis();
      }
      if (end <= fromMs) return { rows: [], nextCursor: null };
      const at = range(fromMs, end);
      const opts = { max: limit, sortDirection: "DESC" };
      const { items } = intersectionId
        ? await db.query("AnomalyAlert", "alertsByIntersection", { intersectionId: key(intersectionId), detectedAt: at }, { ...opts, filter: type ? { type: { eq: type } } : undefined })
        : type
          ? await db.query("AnomalyAlert", "alertsByType", { type: key(type), detectedAt: at }, opts)
          : await db.query("AnomalyAlert", "alertsByTime", { feed: key("all"), detectedAt: at }, opts);
      return { rows: items, nextCursor: items.length === limit ? items[items.length - 1].id : null };
    },
    async getEmergency(id) {
      return db.get("EmergencyEvent", id);
    },
    async getIntersectionsByIds(ids) {
      const unique = [...new Set(ids)].filter((x) => /^INT-\d{3}$/.test(x));
      const found = await Promise.all(unique.map((id) => db.get("Intersection", id)));
      return Object.fromEntries(found.filter(Boolean).map((i) => [i.id, withLocation(i)]));
    },
    // Algorithm 12 step 4: the status condition makes confirmation atomic; the CORRIDOR command follows.
    async confirmEmergencyRoute(id, { route, uid, nowMs, command }) {
      const commandId = randomUUID();
      const ok = await db.update("EmergencyEvent", { id, status: "ROUTE_CONFIRMED", route, confirmedBy: uid, routeConfirmedAt: nowMs, commandId },
        { status: { eq: "PENDING_ROUTE" } });
      if (!ok) return null;
      const { createdAtMs, validUntilMs, ...c } = command;
      await db.create("SignalCommand", { id: commandId, ...c, createdAt: createdAtMs, validUntil: validUntilMs, deliveredAt: null, appliedAt: null,
        expireAt: epoch(createdAtMs + 30 * DAY_MS) });
      return commandId;
    },
    async setEmergencyStatus(id, from, to, extra = {}) {
      if (!(await db.get("EmergencyEvent", id))) return null;
      return db.update("EmergencyEvent", { id, status: to, ...extra, [`${to.toLowerCase()}At`]: now() }, oneOf("status", from));
    },
    async transitionAnomaly(id, from, to, uid, note) {
      if (!(await db.get("AnomalyAlert", id))) return null;
      const who = to === "ACKNOWLEDGED" ? { acknowledgedBy: uid, acknowledgedAt: now() } : { resolvedBy: uid, resolvedAt: now() };
      return db.update("AnomalyAlert", { id, status: to, ...who, ...(note ? { note } : {}) }, oneOf("status", from));
    },
    async addAudit(entry) {
      await db.create("AuditLog", { id: randomUUID(), ...entry, at: now(), expireAt: epoch(now() + 365 * DAY_MS) });
    },
    now: () => iso(now()),
  };
}

export function amplifyTrafficStore(db, { now = () => Date.now() } = {}) {
  const signalFields = (e, startMs) => ({ phase: e.newPhase, mode: e.source, greenStart: iso(startMs), greenEndsAt: iso(startMs + e.greenSec * 1000),
    yellowSec: e.yellowSec, allRedSec: e.allRedSec });
  const recordEvent = async (e, atMs, { workerId, bootId }) => db.create("SignalEvent", {
    id: `${workerId}_${bootId}_${e.intersectionId}_${e.seq}`, intersectionId: e.intersectionId, seq: e.seq, ts: atMs, type: e.type || "PHASE_CHANGE",
    source: e.source, oldPhase: e.oldPhase, newPhase: e.newPhase, reason: e.reason, greenSec: e.greenSec, yellowSec: e.yellowSec,
    allRedSec: e.allRedSec, actorUid: e.actorUid || null, commandId: e.commandId || null, workerId, feed: "all", expireAt: epoch(atMs + 365 * DAY_MS),
  });

  return {
    async applyState(state, { workerId, bootId }) {
      const cur = await db.get("TrafficState", state.intersectionId);
      if (cur && cur.workerId === workerId && cur.bootId === bootId && cur.seq >= state.seq) return { duplicate: true };
      const density = meanDensity(state.lanes);
      await db.put("TrafficState", { id: state.intersectionId, lanes: state.lanes, classCounts: state.classCounts || {}, density,
        colour: densityColour(density), seq: state.seq, workerId, bootId, source: "worker", capturedAt: state.capturedAt || null });
      return { duplicate: false };
    },

    async applySignal(e, meta) {
      const ts = Date.parse(e.ts);
      if (!(await recordEvent(e, ts, meta))) return { duplicate: true };
      await db.put("TrafficState", { id: e.intersectionId, signal: signalFields(e, ts) });
      return { duplicate: false };
    },

    async applyModeChange(e, meta) {
      const ts = Date.parse(e.ts);
      if (!(await recordEvent(e, Date.parse(e.at || e.ts), meta))) return { duplicate: true };
      await db.put("TrafficState", { id: e.intersectionId, signal: signalFields(e, ts) });
      return { duplicate: false };
    },

    async extendGreen(e) {
      const start = Date.parse(e.ts);
      const sig = (await db.get("TrafficState", e.intersectionId))?.signal;
      if (!sig || sig.phase !== e.newPhase || Date.parse(sig.greenStart) !== start) return { duplicate: true };
      await db.update("TrafficState", { id: e.intersectionId, signal: { ...sig, greenEndsAt: iso(start + e.greenSec * 1000) } });
      return { duplicate: false };
    },

    async applySnapshot(snap, { workerId, bootId }) {
      const ts = Date.parse(snap.windowEnd);
      const hour = localHour(ts);
      const created = await db.create("TrafficSnapshot", { id: `${workerId}_${bootId}_${snap.seq}`, intersectionId: snap.intersectionId,
        windowEnd: ts, lanes: snap.lanes, classCounts: snap.classCounts || {}, vehicles: snap.vehicles || 0, workerId, expireAt: epoch(ts + 30 * DAY_MS) });
      if (!created) return { duplicate: true };
      const id = `${snap.intersectionId}_${hour.key}`;
      const maxQueue = Math.max(0, ...Object.values(snap.lanes).map((l) => l.maxQueue || 0));
      for (let attempt = 0; attempt < 6; attempt++) {
        const cur = await db.get("HourlyAggregate", id);
        const classCounts = { ...(cur?.classCounts || {}) };
        for (const [k, v] of Object.entries(snap.classCounts || {})) classCounts[k] = (classCounts[k] || 0) + v;
        const next = { id, intersectionId: snap.intersectionId, hourStart: hour.hourStartMs, weekday: hour.weekday, hour: hour.hour,
          vehicles: (cur?.vehicles || 0) + (snap.vehicles || 0), classCounts, sumDensity: (cur?.sumDensity || 0) + meanDensity(snap.lanes),
          samples: (cur?.samples || 0) + 1, maxQueue: Math.max(maxQueue, cur?.maxQueue || 0), expireAt: epoch(hour.hourStartMs + 730 * DAY_MS),
          source: hourSource(cur?.source, workerId) };
        const ok = cur ? await db.update("HourlyAggregate", next, { samples: { eq: cur.samples } }) : await db.create("HourlyAggregate", next);
        if (ok) return { duplicate: false };
      }
      throw new Error(`hourly aggregate ${id}: too many concurrent updates`);
    },

    async updateCameraStatus({ id, status, lastFrameAt }) {
      return db.update("Camera", { id, status, lastHeartbeat: lastFrameAt || null });
    },

    async createEmergency(e, { workerId, bootId }) {
      const id = `${workerId}_${bootId}_${e.key}`;
      const at = Date.parse(e.detectedAt);
      const ok = await db.create("EmergencyEvent", { id, cameraId: e.cameraId, intersectionId: e.intersectionId, approach: e.approach,
        laneId: e.laneId || null, label: e.label, confidence: e.confidence, status: "PENDING_ROUTE", route: null, confirmedBy: null,
        createdAt: at, workerId, expireAt: epoch(at + 730 * DAY_MS) });
      return { duplicate: !ok, id };
    },

    async upsertAnomaly(a, { workerId, bootId }) {
      const id = `${workerId}_${bootId}_${a.key}`;
      const rank = { LOW: 0, MEDIUM: 1, HIGH: 2 };
      const cur = await db.get("AnomalyAlert", id);
      if (cur) {
        if (cur.status === "RESOLVED" || rank[a.severity] <= rank[cur.severity]) return { written: false };
        const ok = await db.update("AnomalyAlert", { id, severity: a.severity, rule: a.rule, details: { ...(cur.details || {}), ...(a.details || {}) },
          upgradedAt: now() }, { status: { ne: "RESOLVED" } });
        return { written: ok };
      }
      const inter = await db.get("Intersection", a.intersectionId);
      const at = Date.parse(a.detectedAt);
      const ok = await db.create("AnomalyAlert", { id, intersectionId: a.intersectionId, intersectionName: inter?.name || a.intersectionId,
        laneId: a.laneId || null, cameraId: a.cameraId || null, type: a.type, rule: a.rule, severity: a.severity, status: "ACTIVE",
        details: a.details || {}, detectedAt: at, acknowledgedAt: null, acknowledgedBy: null, resolvedAt: null, resolvedBy: null, workerId,
        feed: "all", expireAt: epoch(at + 730 * DAY_MS) });
      return { written: ok };
    },

    async updateEmergencyStatus({ eventId, status, at, detail }) {
      const allowedFrom = { ACTIVE: ["ROUTE_CONFIRMED"], RELEASED: ["ROUTE_CONFIRMED", "ACTIVE"] }[status];
      return db.update("EmergencyEvent", { id: eventId, status, [status === "ACTIVE" ? "activatedAt" : "releasedAt"]: at, ...(detail ? { detail } : {}) },
        oneOf("status", allowedFrom));
    },

    // Demo Mode emergencies that are confirmed or active (corridor recovery in the simulation engine, KAN-208).
    async openDemoEmergencies(workerId) {
      const out = [];
      for (const status of ["ROUTE_CONFIRMED", "ACTIVE"]) {
        const { items } = await db.query("EmergencyEvent", "emergenciesByStatus", { status: key(status) });
        out.push(...items.filter((e) => e.workerId === workerId).map((e) => ({ id: e.id, status: e.status, commandId: e.commandId || null,
          routeConfirmedAt: e.routeConfirmedAt?.toMillis?.() ?? null, activatedAt: e.activatedAt?.toMillis?.() ?? null })));
      }
      return out;
    },

    async takeCommands(intersectionIds) {
      if (!intersectionIds?.length) return [];
      const out = [];
      for (const intersectionId of intersectionIds) {
        const { items } = await db.query("SignalCommand", "commandsByIntersection", { intersectionId: key(intersectionId) }, { filter: { status: { eq: "PENDING" } } });
        for (const c of items) {
          if (c.validUntil.toMillis() < now()) {
            await db.update("SignalCommand", { id: c.id, status: "EXPIRED" }, { status: { eq: "PENDING" } });
            continue;
          }
          if (await db.update("SignalCommand", { id: c.id, status: "DELIVERED", deliveredAt: now() }, { status: { eq: "PENDING" } })) {
            out.push({ id: c.id, intersectionId: c.intersectionId, type: c.type, payload: c.payload, createdBy: c.createdBy });
          }
        }
      }
      return out;
    },

    async recordCommandResult({ id, status, detail }) {
      return db.update("SignalCommand", { id, status, detail: detail || null, appliedAt: status === "APPLIED" ? now() : null });
    },

    async previewCameras() {
      return (await db.list("Camera", { filter: { previewRequestedUntil: { gt: iso(now()) } } })).map((c) => c.id);
    },

    async writePreview({ cameraId, jpeg, capturedAt, vehicles }) {
      await db.put("CameraPreview", { id: cameraId, jpeg, vehicles: vehicles || 0, capturedAt, expireAt: epoch(now() + DAY_MS) });
    },

    async listIntersectionLimits() {
      return (await db.list("Intersection")).map((i) => ({ id: i.id, minGreenSec: i.minGreenSec ?? 10, maxGreenSec: i.maxGreenSec ?? 60 }));
    },

    async getSettings() {
      const s = (await db.get("Setting", "system")) || {};
      return { emergencyThreshold: s.emergencyThreshold ?? 0.5, emergencyFrames: s.emergencyFrames ?? 3 };
    },

    async listCameras() {
      return (await db.list("Camera")).map((c) => ({ id: c.id, intersectionId: c.intersectionId, approach: c.approach, scheme: c.scheme,
        rtspHost: c.rtspHost, calibration: c.calibration?.status || "UNCALIBRATED" }));
    },
  };
}

export { timestamp };

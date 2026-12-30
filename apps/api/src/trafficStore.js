// Firestore writes for worker uplinks (Version 6.1, Section 5.5.3): currentTrafficState, trafficSnapshots,
// hourlyAggregates and camera status. All writes are idempotent so retried uplinks never double count.
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { densityColour } from "@tos/shared";

const DAY_MS = 24 * 3600 * 1000;
const KARACHI_OFFSET_MS = 5 * 3600 * 1000; // Asia/Karachi is UTC+5 all year (no daylight saving)

// hourlyAggregates key and fields for a timestamp, in local (Asia/Karachi) time.
export function localHour(ms) {
  const d = new Date(ms + KARACHI_OFFSET_MS);
  const pad = (n) => String(n).padStart(2, "0");
  const key = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}`;
  const hourStartMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours()) - KARACHI_OFFSET_MS;
  return { key, hourStartMs, weekday: d.getUTCDay(), hour: d.getUTCHours() };
}

export function meanDensity(lanes) {
  const values = Object.values(lanes).map((l) => l.density ?? l.avgDensity ?? 0);
  return values.length ? Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 1000) / 1000 : 0;
}

export function firestoreTrafficStore(db) {
  return {
    // Merges the live state unless it is older than what is stored for the same worker run.
    async applyState(state, { workerId, bootId }) {
      const ref = db.collection("currentTrafficState").doc(state.intersectionId);
      return db.runTransaction(async (tx) => {
        const cur = (await tx.get(ref)).data();
        if (cur && cur.workerId === workerId && cur.bootId === bootId && cur.seq >= state.seq) return { duplicate: true };
        const density = meanDensity(state.lanes);
        tx.set(ref, {
          intersectionId: state.intersectionId, lanes: state.lanes, classCounts: state.classCounts || {},
          density, colour: densityColour(density), seq: state.seq, workerId, bootId, source: "worker",
          capturedAt: state.capturedAt ? Timestamp.fromDate(new Date(state.capturedAt)) : null,
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return { duplicate: false };
      });
    },

    // Records the phase change (signalEvents, SC-04) and sets the live signal state used for the countdown (SC-02).
    async applySignal(e, { workerId, bootId }) {
      const ts = new Date(e.ts).getTime();
      const eventRef = db.collection("signalEvents").doc(`${workerId}_${bootId}_${e.intersectionId}_${e.seq}`);
      const stateRef = db.collection("currentTrafficState").doc(e.intersectionId);
      return db.runTransaction(async (tx) => {
        if ((await tx.get(eventRef)).exists) return { duplicate: true };
        tx.create(eventRef, {
          intersectionId: e.intersectionId, ts: Timestamp.fromMillis(ts), source: e.source, oldPhase: e.oldPhase,
          newPhase: e.newPhase, reason: e.reason, greenSec: e.greenSec, actorUid: e.actorUid || null,
          commandId: e.commandId || null, workerId, expireAt: Timestamp.fromMillis(ts + 365 * DAY_MS),
        });
        tx.set(stateRef, {
          intersectionId: e.intersectionId,
          signal: { phase: e.newPhase, mode: e.source, greenStart: Timestamp.fromMillis(ts),
            greenEndsAt: Timestamp.fromMillis(ts + e.greenSec * 1000), yellowSec: e.yellowSec, allRedSec: e.allRedSec },
          signalUpdatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return { duplicate: false };
      });
    },

    // Control-mode change on the current green (DM-03: override start or release): audited and shown live.
    async applyModeChange(e, { workerId, bootId }) {
      const ts = new Date(e.ts).getTime();
      const at = new Date(e.at || e.ts).getTime();
      const eventRef = db.collection("signalEvents").doc(`${workerId}_${bootId}_${e.intersectionId}_${e.seq}`);
      const stateRef = db.collection("currentTrafficState").doc(e.intersectionId);
      return db.runTransaction(async (tx) => {
        if ((await tx.get(eventRef)).exists) return { duplicate: true };
        tx.create(eventRef, {
          intersectionId: e.intersectionId, ts: Timestamp.fromMillis(at), source: e.source, oldPhase: e.oldPhase,
          newPhase: e.newPhase, reason: e.reason, greenSec: e.greenSec, actorUid: e.actorUid || null,
          commandId: e.commandId || null, workerId, expireAt: Timestamp.fromMillis(at + 365 * DAY_MS),
        });
        tx.set(stateRef, { intersectionId: e.intersectionId, signal: { phase: e.newPhase, mode: e.source,
          greenStart: Timestamp.fromMillis(ts), greenEndsAt: Timestamp.fromMillis(ts + e.greenSec * 1000),
          yellowSec: e.yellowSec, allRedSec: e.allRedSec }, signalUpdatedAt: FieldValue.serverTimestamp() }, { merge: true });
        return { duplicate: false };
      });
    },

    // Adaptive extension of the current green (SC-01): moves the countdown end, no audit record. Ignored if the
    // junction has already moved on to another green.
    async extendGreen(e) {
      const ref = db.collection("currentTrafficState").doc(e.intersectionId);
      const start = new Date(e.ts).getTime();
      return db.runTransaction(async (tx) => {
        const sig = (await tx.get(ref)).data()?.signal;
        if (!sig || sig.phase !== e.newPhase || sig.greenStart?.toMillis() !== start) return { duplicate: true };
        tx.update(ref, { "signal.greenEndsAt": Timestamp.fromMillis(start + e.greenSec * 1000),
          signalUpdatedAt: FieldValue.serverTimestamp() });
        return { duplicate: false };
      });
    },

    // Creates the snapshot and adds it to the hour's totals in one transaction (no-op if already applied).
    async applySnapshot(snap, { workerId, bootId }) {
      const ts = new Date(snap.windowEnd).getTime();
      const hour = localHour(ts);
      const snapRef = db.collection("trafficSnapshots").doc(`${workerId}_${bootId}_${snap.seq}`);
      const hourRef = db.collection("hourlyAggregates").doc(`${snap.intersectionId}_${hour.key}`);
      return db.runTransaction(async (tx) => {
        const [existing, hourDoc] = await Promise.all([tx.get(snapRef), tx.get(hourRef)]);
        if (existing.exists) return { duplicate: true };
        const maxQueue = Math.max(0, ...Object.values(snap.lanes).map((l) => l.maxQueue || 0));
        tx.create(snapRef, {
          intersectionId: snap.intersectionId, ts: Timestamp.fromMillis(ts), lanes: snap.lanes,
          classCounts: snap.classCounts || {}, vehicles: snap.vehicles || 0, workerId,
          expireAt: Timestamp.fromMillis(ts + 30 * DAY_MS),
        });
        const classInc = Object.fromEntries(Object.entries(snap.classCounts || {}).map(([k, v]) => [k, FieldValue.increment(v)]));
        tx.set(hourRef, {
          intersectionId: snap.intersectionId, hourStart: Timestamp.fromMillis(hour.hourStartMs),
          weekday: hour.weekday, hour: hour.hour,
          vehicles: FieldValue.increment(snap.vehicles || 0), classCounts: classInc,
          sumDensity: FieldValue.increment(meanDensity(snap.lanes)), samples: FieldValue.increment(1),
          maxQueue: Math.max(maxQueue, hourDoc.data()?.maxQueue || 0),
          expireAt: Timestamp.fromMillis(hour.hourStartMs + 730 * DAY_MS),
        }, { merge: true });
        return { duplicate: false };
      });
    },

    // Updates status and heartbeat of a registered camera; unknown cameras are ignored.
    async updateCameraStatus({ id, status, lastFrameAt }) {
      try {
        await db.collection("cameras").doc(id).update({
          status, lastHeartbeat: lastFrameAt ? Timestamp.fromDate(new Date(lastFrameAt)) : null,
        });
        return true;
      } catch (err) {
        if (err.code === 5) return false; // NOT_FOUND
        throw err;
      }
    },

    // Confirmed emergency vehicle (EV-01, Algorithm 3): stored once as PENDING_ROUTE; the dashboard asks an operator
    // for the route. Nothing else happens until a route is confirmed.
    async createEmergency(e, { workerId, bootId }) {
      const ref = db.collection("emergencyEvents").doc(`${workerId}_${bootId}_${e.key}`);
      const at = new Date(e.detectedAt).getTime();
      try {
        await ref.create({ cameraId: e.cameraId, intersectionId: e.intersectionId, approach: e.approach,
          laneId: e.laneId || null, label: e.label, confidence: e.confidence, status: "PENDING_ROUTE",
          route: null, confirmedBy: null, createdAt: Timestamp.fromMillis(at), routeConfirmedAt: null,
          activatedAt: null, releasedAt: null, workerId, expireAt: Timestamp.fromMillis(at + 730 * DAY_MS) });
        return { duplicate: false, id: ref.id };
      } catch (err) {
        if (err.code === 6) return { duplicate: true, id: ref.id };   // ALREADY_EXISTS: retried uplink
        throw err;
      }
    },

    // Anomaly alert (AD-01): created ACTIVE once per worker alert key; a later message with a higher severity
    // upgrades it in place (unless an operator already resolved it). Intersection name denormalised for lists.
    async upsertAnomaly(a, { workerId, bootId }) {
      const ref = db.collection("anomalyAlerts").doc(`${workerId}_${bootId}_${a.key}`);
      const rank = { LOW: 0, MEDIUM: 1, HIGH: 2 };
      return db.runTransaction(async (tx) => {
        const cur = await tx.get(ref);
        if (cur.exists) {
          const c = cur.data();
          if (c.status === "RESOLVED" || rank[a.severity] <= rank[c.severity]) return { written: false };
          tx.update(ref, { severity: a.severity, rule: a.rule, details: { ...(c.details || {}), ...(a.details || {}) },
            upgradedAt: FieldValue.serverTimestamp() });
          return { written: true };
        }
        const inter = await tx.get(db.collection("intersections").doc(a.intersectionId));
        const at = new Date(a.detectedAt).getTime();
        tx.create(ref, { intersectionId: a.intersectionId, intersectionName: inter.exists ? inter.data().name : a.intersectionId,
          laneId: a.laneId || null, cameraId: a.cameraId || null, type: a.type, rule: a.rule, severity: a.severity,
          status: "ACTIVE", details: a.details || {}, detectedAt: Timestamp.fromMillis(at), acknowledgedAt: null,
          acknowledgedBy: null, resolvedAt: null, resolvedBy: null, workerId, expireAt: Timestamp.fromMillis(at + 730 * DAY_MS) });
        return { written: true };
      });
    },

    // Corridor status from the worker (Algorithm 7 step 6): ROUTE_CONFIRMED -> ACTIVE -> RELEASED only; a cancelled
    // or rejected event is never overwritten.
    async updateEmergencyStatus({ eventId, status, at, detail }) {
      const ref = db.collection("emergencyEvents").doc(eventId);
      const allowedFrom = { ACTIVE: ["ROUTE_CONFIRMED"], RELEASED: ["ROUTE_CONFIRMED", "ACTIVE"] }[status];
      return db.runTransaction(async (tx) => {
        const cur = await tx.get(ref);
        if (!cur.exists || !allowedFrom.includes(cur.data().status)) return false;
        tx.update(ref, { status, [status === "ACTIVE" ? "activatedAt" : "releasedAt"]: Timestamp.fromDate(new Date(at)),
          ...(detail ? { detail } : {}) });
        return true;
      });
    },

    // Pending commands for the worker's intersections (DM-03): returned once and marked DELIVERED; commands not
    // picked up before validUntil are marked EXPIRED instead.
    async takeCommands(intersectionIds) {
      if (!intersectionIds?.length) return [];
      const snap = await db.collection("signalCommands").where("intersectionId", "in", intersectionIds)
        .where("status", "==", "PENDING").orderBy("createdAt").get();
      if (snap.empty) return [];
      const now = Timestamp.now();
      const batch = db.batch();
      const out = [];
      for (const d of snap.docs) {
        const c = d.data();
        if (c.validUntil.toMillis() < now.toMillis()) {
          batch.update(d.ref, { status: "EXPIRED" });
          continue;
        }
        batch.update(d.ref, { status: "DELIVERED", deliveredAt: now });
        out.push({ id: d.id, intersectionId: c.intersectionId, type: c.type, payload: c.payload, createdBy: c.createdBy });
      }
      await batch.commit();
      return out;
    },

    async recordCommandResult({ id, status, detail }) {
      try {
        await db.collection("signalCommands").doc(id).update({ status, detail: detail || null,
          appliedAt: status === "APPLIED" ? FieldValue.serverTimestamp() : null });
        return true;
      } catch (err) {
        if (err.code === 5) return false;
        throw err;
      }
    },

    // Cameras with an open preview request (previewRequestedUntil in the future).
    async previewCameras() {
      const snap = await db.collection("cameras").where("previewRequestedUntil", ">", Timestamp.now()).get();
      return snap.docs.map((d) => d.id);
    },

    async writePreview({ cameraId, jpeg, capturedAt, vehicles }) {
      await db.collection("cameraPreviews").doc(cameraId).set({
        jpeg, vehicles: vehicles || 0, capturedAt: Timestamp.fromDate(new Date(capturedAt)),
        receivedAt: FieldValue.serverTimestamp(), expireAt: Timestamp.fromMillis(Date.now() + DAY_MS),
      });
    },

    // Green-time limits per intersection for the worker's controller (SC-03); defaults 10 / 60 s.
    async listIntersectionLimits() {
      const snap = await db.collection("intersections").get();
      return snap.docs.map((d) => ({ id: d.id, minGreenSec: d.data().minGreenSec ?? 10, maxGreenSec: d.data().maxGreenSec ?? 60 }));
    },

    async getSettings() {
      const snap = await db.collection("settings").doc("system").get();
      const s = snap.exists ? snap.data() : {};
      return { emergencyThreshold: s.emergencyThreshold ?? 0.5, emergencyFrames: s.emergencyFrames ?? 3 };
    },

    async listCameras() {
      const snap = await db.collection("cameras").get();
      return snap.docs.map((d) => {
        const c = d.data();
        return { id: d.id, intersectionId: c.intersectionId, approach: c.approach, scheme: c.scheme,
          rtspHost: c.rtspHost, calibration: c.calibration?.status || "UNCALIBRATED" };
      });
    },
  };
}

// Firestore data access (Version 6.1 data model: users/{uid}, auditLogs/{autoId}, intersections, cameras).
import { FieldValue, Timestamp } from "firebase-admin/firestore";

const ONE_YEAR_MS = 365 * 24 * 3600 * 1000;

export function firestoreStore(db) {
  return {
    async getUser(uid) {
      const snap = await db.collection("users").doc(uid).get();
      return snap.exists ? { uid, ...snap.data() } : null;
    },
    async listUsers(limit = 50) {
      const snap = await db.collection("users").orderBy("displayName").limit(limit).get();
      return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
    },
    async setUser(uid, data) {
      await db.collection("users").doc(uid).set({ ...data, createdAt: FieldValue.serverTimestamp() }, { merge: true });
    },
    async updateUser(uid, data) {
      await db.collection("users").doc(uid).set(data, { merge: true });
    },
    async getIntersection(id) {
      const snap = await db.collection("intersections").doc(id).get();
      return snap.exists ? { id, ...snap.data() } : null;
    },
    async updateIntersection(id, data) {
      await db.collection("intersections").doc(id).set({ ...data, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    },
    async getCamera(id) {
      const snap = await db.collection("cameras").doc(id).get();
      return snap.exists ? { id, ...snap.data() } : null;
    },
    async createCamera(id, data) {
      await db.collection("cameras").doc(id).create({ ...data, createdAt: FieldValue.serverTimestamp() });
    },
    async setPreviewRequest(id, untilMs) {
      await db.collection("cameras").doc(id).update({
        previewRequestedUntil: untilMs ? Timestamp.fromMillis(untilMs) : null,
      });
    },
    async deleteCamera(id) {
      await db.collection("cameras").doc(id).delete();
    },
    async createCommand({ createdAtMs, validUntilMs, ...data }) {
      const ref = await db.collection("signalCommands").add({ ...data, createdAt: Timestamp.fromMillis(createdAtMs),
        validUntil: Timestamp.fromMillis(validUntilMs), deliveredAt: null, appliedAt: null,
        expireAt: Timestamp.fromMillis(createdAtMs + 30 * 24 * 3600 * 1000) });
      return ref.id;
    },
    async getSettings() {
      const snap = await db.collection("settings").doc("system").get();
      return snap.exists ? snap.data() : {};
    },
    async listStates() {
      return (await db.collection("currentTrafficState").get()).docs.map((d) => ({ id: d.id, ...d.data(), updatedAtMs: d.data().updatedAt?.toMillis?.() ?? null }));
    },
    async listCameraHealth() {
      return (await db.collection("cameras").get()).docs.map((d) => ({ id: d.id, intersectionId: d.data().intersectionId, status: d.data().status,
        scheme: d.data().scheme, demoVideo: d.data().demoVideo || null, lastHeartbeatMs: d.data().lastHeartbeat?.toMillis?.() ?? null }));
    },
    async signalEventsBetween(fromMs, toMs) {
      const { Timestamp } = await import("firebase-admin/firestore");
      const snap = await db.collection("signalEvents").where("ts", ">=", Timestamp.fromMillis(fromMs)).where("ts", "<", Timestamp.fromMillis(toMs)).get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async getSimulation() {
      const snap = await db.collection("simulation").doc("demo").get();
      return snap.exists ? snap.data() : null;
    },
    async putSimulation(sim) {
      await db.collection("simulation").doc("demo").set({ ...sim, id: "demo" });
    },
    async updateSettings(change, uid) {
      await db.collection("settings").doc("system").set({ ...change, updatedBy: uid,
        updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    },
    // hourlyAggregates for one intersection and [fromMs, toMs), cursor pages of 200 (composite index
    // intersectionId ASC, hourStart ASC).
    async hourlyAggregates(intersectionId, fromMs, toMs) {
      const rows = [];
      let q = db.collection("hourlyAggregates").where("intersectionId", "==", intersectionId)
        .where("hourStart", ">=", Timestamp.fromMillis(fromMs)).where("hourStart", "<", Timestamp.fromMillis(toMs))
        .orderBy("hourStart").limit(200);
      for (;;) {
        const snap = await q.get();
        for (const d of snap.docs) rows.push({ ...d.data(), hourStartMs: d.data().hourStart.toMillis() });
        if (snap.size < 200) return rows;
        q = q.startAfter(snap.docs[snap.docs.length - 1]);
      }
    },
    async listIntersectionIds() {
      const snap = await db.collection("intersections").select().get();
      return snap.docs.map((d) => d.id).sort();
    },
    // count() aggregation queries for one intersection and [fromMs, toMs) (daily job).
    async countEvents(intersectionId, fromMs, toMs) {
      const range = (col, field) => db.collection(col).where("intersectionId", "==", intersectionId)
        .where(field, ">=", Timestamp.fromMillis(fromMs)).where(field, "<", Timestamp.fromMillis(toMs)).count().get();
      const [a, e] = await Promise.all([range("anomalyAlerts", "detectedAt"), range("emergencyEvents", "createdAt")]);
      return { anomalies: a.data().count, emergencies: e.data().count };
    },
    async dailyExists(ids) {
      if (!ids.length) return new Set();
      const snaps = await db.getAll(...ids.map((id) => db.collection("dailyAggregates").doc(id)));
      return new Set(snaps.filter((s) => s.exists).map((s) => s.id));
    },
    // dailyAggregates/{intersectionId}_{yyyyMMdd}; deterministic ID, so re-running a day overwrites it.
    async setDaily({ dateMs, ...doc }) {
      await db.collection("dailyAggregates").doc(`${doc.intersectionId}_${doc.dateKey}`).set({ ...doc,
        date: Timestamp.fromMillis(dateMs), builtAt: FieldValue.serverTimestamp(), expireAt: Timestamp.fromMillis(dateMs + 730 * 86_400_000) });
    },
    // dailyAggregates for one intersection and [fromMs, toMs) (<= `max` documents: 31 for the API, 366 for reports;
    // index intersectionId ASC, date ASC).
    async dailyAggregates(intersectionId, fromMs, toMs, max = 31) {
      const snap = await db.collection("dailyAggregates").where("intersectionId", "==", intersectionId)
        .where("date", ">=", Timestamp.fromMillis(fromMs)).where("date", "<", Timestamp.fromMillis(toMs)).orderBy("date").limit(max).get();
      return snap.docs.map((d) => ({ ...d.data(), dateMs: d.data().date.toMillis() }));
    },
    // Emergency events of one intersection in [fromMs, toMs), oldest first, cursor pages of 200 (HR-03 report).
    async emergencyHistory(intersectionId, fromMs, toMs) {
      const rows = [];
      let q = db.collection("emergencyEvents").where("intersectionId", "==", intersectionId)
        .where("createdAt", ">=", Timestamp.fromMillis(fromMs)).where("createdAt", "<", Timestamp.fromMillis(toMs))
        .orderBy("createdAt", "desc").limit(200);
      for (;;) {
        const snap = await q.get();
        rows.push(...snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        if (snap.size < 200) return rows.reverse();
        q = q.startAfter(snap.docs[snap.docs.length - 1]);
      }
    },
    // HR-03: reports/{id} records (rate limit and history; files are downloaded directly - no Cloud Storage on Spark).
    async countRecentReports(uid, sinceMs) {
      const snap = await db.collection("reports").where("requestedBy", "==", uid)
        .where("createdAt", ">=", Timestamp.fromMillis(sinceMs)).count().get();
      return snap.data().count;
    },
    async addReport({ createdAtMs, ...data }) {
      await db.collection("reports").add({ ...data, createdAt: Timestamp.fromMillis(createdAtMs),
        expireAt: Timestamp.fromMillis(createdAtMs + 30 * 86_400_000) });
    },
    // AD-03 anomaly history, newest first: optional intersection and type filters on [fromMs, toMs); one page of
    // `limit` after the document `afterId`. Indexes (intersectionId | type | both) + detectedAt DESC.
    async anomalyHistory({ intersectionId, type, fromMs, toMs, limit, afterId }) {
      let q = db.collection("anomalyAlerts");
      if (intersectionId) q = q.where("intersectionId", "==", intersectionId);
      if (type) q = q.where("type", "==", type);
      q = q.where("detectedAt", ">=", Timestamp.fromMillis(fromMs)).where("detectedAt", "<", Timestamp.fromMillis(toMs))
        .orderBy("detectedAt", "desc").limit(limit);
      if (afterId) {
        const after = await db.collection("anomalyAlerts").doc(afterId).get();
        if (!after.exists) return { rows: [], nextCursor: null };
        q = q.startAfter(after);
      }
      const snap = await q.get();
      return { rows: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
        nextCursor: snap.size === limit ? snap.docs[snap.size - 1].id : null };
    },
    async getEmergency(id) {
      const snap = await db.collection("emergencyEvents").doc(id).get();
      return snap.exists ? { id, ...snap.data() } : null;
    },
    async getIntersectionsByIds(ids) {
      const unique = [...new Set(ids)].filter((x) => /^INT-\d{3}$/.test(x));
      const snaps = await Promise.all(unique.map((id) => db.collection("intersections").doc(id).get()));
      return Object.fromEntries(snaps.filter((s) => s.exists).map((s) => [s.id, s.data()]));
    },
    // Algorithm 12 step 4: route confirmation and CORRIDOR command in one transaction; null if no longer pending.
    async confirmEmergencyRoute(id, { route, uid, nowMs, command }) {
      const ref = db.collection("emergencyEvents").doc(id);
      const cmdRef = db.collection("signalCommands").doc();
      return db.runTransaction(async (tx) => {
        const cur = await tx.get(ref);
        if (!cur.exists || cur.data().status !== "PENDING_ROUTE") return null;
        const { createdAtMs, validUntilMs, ...c } = command;
        tx.update(ref, { status: "ROUTE_CONFIRMED", route, confirmedBy: uid, routeConfirmedAt: Timestamp.fromMillis(nowMs),
          commandId: cmdRef.id });
        tx.create(cmdRef, { ...c, createdAt: Timestamp.fromMillis(createdAtMs), validUntil: Timestamp.fromMillis(validUntilMs),
          deliveredAt: null, appliedAt: null, expireAt: Timestamp.fromMillis(createdAtMs + 30 * 24 * 3600 * 1000) });
        return cmdRef.id;
      });
    },
    // Moves an event to `to` if it is currently in one of `from`; null if missing, false if in another state.
    async setEmergencyStatus(id, from, to, extra = {}) {
      const ref = db.collection("emergencyEvents").doc(id);
      return db.runTransaction(async (tx) => {
        const cur = await tx.get(ref);
        if (!cur.exists) return null;
        if (!from.includes(cur.data().status)) return false;
        tx.update(ref, { status: to, ...extra, [`${to.toLowerCase()}At`]: FieldValue.serverTimestamp() });
        return true;
      });
    },
    // AD-02: moves an alert to `to` if it is in one of `from`; null if missing, false if not allowed.
    async transitionAnomaly(id, from, to, uid, note) {
      const ref = db.collection("anomalyAlerts").doc(id);
      return db.runTransaction(async (tx) => {
        const cur = await tx.get(ref);
        if (!cur.exists) return null;
        if (!from.includes(cur.data().status)) return false;
        const who = to === "ACKNOWLEDGED" ? { acknowledgedBy: uid, acknowledgedAt: FieldValue.serverTimestamp() }
          : { resolvedBy: uid, resolvedAt: FieldValue.serverTimestamp() };
        tx.update(ref, { status: to, ...who, ...(note ? { note } : {}) });
        return true;
      });
    },
    async addAudit(entry) {
      await db.collection("auditLogs").add({
        ...entry,
        ts: FieldValue.serverTimestamp(),
        expireAt: Timestamp.fromMillis(Date.now() + ONE_YEAR_MS),
      });
    },
    now: () => Timestamp.now(),
  };
}

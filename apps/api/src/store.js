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

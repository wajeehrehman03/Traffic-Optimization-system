// Firestore data access for users and audit logs (Version 6.1 data model: users/{uid}, auditLogs/{autoId}).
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

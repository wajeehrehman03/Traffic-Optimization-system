import { useEffect, useState } from "react";
import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "../firebase.js";

export const OPEN_STATUSES = ["PENDING_ROUTE", "ROUTE_CONFIRMED", "ACTIVE"];
export const REMIND_AFTER_S = 20;     // Algorithm 12 step 5: alert again when no route is chosen within 20 s

const millis = (t) => (typeof t === "number" ? t : t?.toMillis?.() ?? null);

// Adds display fields: seconds waiting for a route, whether to remind, and how long the corridor has been active.
export function describeEmergency(e, now = Date.now()) {
  const created = millis(e.createdAt);
  const activated = millis(e.activatedAt);
  const waitingS = e.status === "PENDING_ROUTE" && created ? Math.max(0, Math.floor((now - created) / 1000)) : 0;
  return { ...e, waitingS, remind: e.status === "PENDING_ROUTE" && waitingS >= REMIND_AFTER_S,
    activeForS: e.status === "ACTIVE" && activated ? Math.max(0, Math.floor((now - activated) / 1000)) : null };
}

// EV-02 (S5-5): open emergency events through a Firestore listener (index status + createdAt).
export function useEmergencies() {
  const [state, setState] = useState({ events: [], error: null });
  useEffect(() => {
    const q = query(collection(db, "emergencyEvents"), where("status", "in", OPEN_STATUSES), orderBy("createdAt", "desc"), limit(20));
    return onSnapshot(q, (s) => setState({ events: s.docs.map((d) => ({ id: d.id, ...d.data() })), error: null }),
      (err) => setState({ events: [], error: err.code || "unknown" }));
  }, []);
  return state;
}

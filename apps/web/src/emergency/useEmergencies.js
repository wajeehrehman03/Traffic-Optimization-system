import { useEffect, useState } from "react";
import { newest, watch } from "../data.js";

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

// EV-02 (S5-5): open emergency events through an Amplify Data subscription, newest first.
export function useEmergencies() {
  const [state, setState] = useState({ events: [], error: null });
  useEffect(() => {
    return watch("EmergencyEvent", { filter: { or: OPEN_STATUSES.map((s) => ({ status: { eq: s } })) }, sort: newest("createdAt"), limit: 20 },
      (events) => setState({ events, error: null }), (code) => setState({ events: [], error: code }));
  }, []);
  return state;
}

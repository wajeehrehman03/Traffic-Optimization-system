import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase.js";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import EmergencyList from "./EmergencyList.jsx";
import { useEmergencies } from "./useEmergencies.js";

export function useIntersections() {
  const [list, setList] = useState([]);
  useEffect(() => onSnapshot(collection(db, "intersections"), (s) => setList(s.docs.map((d) => ({ id: d.id, ...d.data() })))), []);
  return list;
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

// Live emergency alerts with operator actions (EV-02, S5-4). `compact` renders the banner shown on every page.
export default function EmergencyAlerts({ compact = false }) {
  const { profile, getToken } = useAuth();
  const { events, error } = useEmergencies();
  const intersections = useIntersections();
  const now = useNow();
  const post = async (path, body) => apiFetch(`/emergency/${path}`, { method: "POST", token: await getToken(), body });
  const canAct = ["ADMIN", "OPERATOR"].includes(profile.role);
  if (error && !compact) return <p role="alert" className="text-sm text-red-400">Could not load emergency alerts ({error}).</p>;
  return (
    <EmergencyList events={events} intersections={intersections} now={now} canAct={canAct} compact={compact}
      onConfirm={(id, route) => post(`${id}/route`, { route })}
      onReject={(id, reason) => post(`${id}/reject`, { reason })}
      onCancel={(id) => post(`${id}/cancel`, {})} />
  );
}

import { useEffect, useState } from "react";
import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "../firebase.js";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import DemoBadge from "../DemoBadge.jsx";

export const OPEN = ["ACTIVE", "ACKNOWLEDGED"];
const TYPE_LABEL = { CONGESTION: "Congestion", BREAKDOWN: "Breakdown", ACCIDENT: "Suspected accident", DATA_QUALITY: "Camera / data problem" };
const SEVERITY_STYLE = { HIGH: "bg-red-600", MEDIUM: "bg-amber-600", LOW: "bg-slate-600" };
const fmt = (ts) => { const ms = ts?.toMillis?.() ?? ts; return ms ? new Date(ms).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour12: false }) : "-"; };

// Open anomaly alerts via a Firestore listener (index status + detectedAt); every session sees changes live.
export function useAnomalies() {
  const [state, setState] = useState({ alerts: [], error: null });
  useEffect(() => {
    const q = query(collection(db, "anomalyAlerts"), where("status", "in", OPEN), orderBy("detectedAt", "desc"), limit(100));
    return onSnapshot(q, (s) => setState({ alerts: s.docs.map((d) => ({ id: d.id, ...d.data() })), error: null }),
      (err) => setState({ alerts: [], error: err.code || "unknown" }));
  }, []);
  return state;
}

// AD-02 alert centre list: acknowledge and resolve (ADMIN/OPERATOR); REPORTER sees the list only.
export function AnomalyList({ alerts, canAct, onAction }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  if (!alerts.length) return <p className="text-sm text-slate-500">No open traffic alerts.</p>;
  async function act(id, action) {
    setBusy(`${id}:${action}`);
    setError(null);
    try {
      await onAction(id, action);
    } catch (err) {
      setError(err.code || "failed");
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-sm text-red-400">Could not update the alert ({error}).</p>}
      <table className="w-full text-sm" aria-label="Traffic alerts">
        <thead className="text-left text-xs text-slate-500">
          <tr><th className="py-1">Detected</th><th>Severity</th><th>Type</th><th>Location</th><th>Status</th><th /></tr>
        </thead>
        <tbody>
          {alerts.map((a) => (
            <tr key={a.id} className="border-t border-slate-800" data-status={a.status}>
              <td className="py-1.5">{fmt(a.detectedAt)}</td>
              <td><span className={`rounded px-1.5 text-xs ${SEVERITY_STYLE[a.severity] || ""}`}>{a.severity}</span></td>
              <td>{TYPE_LABEL[a.type] || a.type}<DemoBadge workerId={a.workerId} /><span className="block text-xs text-slate-500">{a.rule}</span></td>
              <td>{a.intersectionName}{a.laneId ? ` · lane ${a.laneId}` : ""}</td>
              <td>{a.status === "ACKNOWLEDGED" ? `Acknowledged by ${a.acknowledgedBy}` : "Active"}</td>
              <td className="text-right space-x-2 whitespace-nowrap">
                {canAct && a.status === "ACTIVE" && (
                  <button disabled={!!busy} onClick={() => act(a.id, "acknowledge")} className="rounded border border-slate-600 px-2 py-0.5 text-xs">Acknowledge</button>
                )}
                {canAct && (
                  <button disabled={!!busy} onClick={() => act(a.id, "resolve")} className="rounded border border-green-700 px-2 py-0.5 text-xs text-green-300">Resolve</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AnomalyAlerts() {
  const { profile, getToken } = useAuth();
  const { alerts, error } = useAnomalies();
  const onAction = async (id, action) => apiFetch(`/anomalies/${id}/${action}`, { method: "POST", token: await getToken(), body: {} });
  if (error) return <p role="alert" className="text-sm text-red-400">Could not load traffic alerts ({error}).</p>;
  return <AnomalyList alerts={alerts} canAct={["ADMIN", "OPERATOR"].includes(profile.role)} onAction={onAction} />;
}

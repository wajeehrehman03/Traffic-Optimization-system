import { useState } from "react";
import EmergencyRouteDialog from "./EmergencyRouteDialog.jsx";
import { describeEmergency } from "./useEmergencies.js";
import DemoBadge from "../DemoBadge.jsx";

const LABELS = { ambulance: "Ambulance", "fire engine": "Fire engine", "police vehicle": "Police vehicle" };

function statusText(e, name) {
  const route = (e.route || []).map((r) => name(r.intersectionId)).join(" → ");
  if (e.status === "PENDING_ROUTE") return `Awaiting route confirmation (${e.waitingS} s)`;
  if (e.status === "ROUTE_CONFIRMED") return `Corridor requested: ${route}`;
  return `Green corridor active for ${e.activeForS ?? 0} s: ${route}`;
}

// EV-02 alert list (S5-4): used compact as the banner on every page and in full on the Alerts page (PID5).
export default function EmergencyList({ events, intersections, now, canAct, compact = false, onConfirm, onReject, onCancel }) {
  const [open, setOpen] = useState(null);
  const byId = Object.fromEntries(intersections.map((i) => [i.id, i]));
  const name = (id) => byId[id]?.name || id;
  if (!events.length) return compact ? null : <p className="text-sm text-slate-500">No emergency vehicles at the moment.</p>;
  return (
    <ul className="space-y-2" aria-label="Emergency alerts">
      {events.map((raw) => {
        const e = describeEmergency(raw, now);
        return (
          <li key={e.id} className={`rounded-md border p-3 ${e.remind ? "border-red-400 animate-pulse" : "border-red-500/50"} bg-red-950/40`}>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <strong className="text-red-200">{LABELS[e.label] || e.label}</strong>
              <DemoBadge workerId={e.workerId} title="Simulated emergency for the demonstration" />
              <span>at {name(e.intersectionId)} ({e.approach} approach)</span>
              <span className="text-red-100/80" data-status={e.status}>{statusText(e, name)}</span>
              {e.remind && <span className="rounded bg-red-600 px-1.5 text-xs">Reminder: choose a route</span>}
              {canAct && e.status === "PENDING_ROUTE" && (
                <button onClick={() => setOpen(open === e.id ? null : e.id)} className="ml-auto rounded border border-red-400 px-2 py-0.5 text-xs">
                  {open === e.id ? "Close" : "Choose route"}
                </button>
              )}
              {canAct && ["ROUTE_CONFIRMED", "ACTIVE"].includes(e.status) && (
                <button onClick={() => onCancel(e.id)} className="ml-auto rounded border border-slate-500 px-2 py-0.5 text-xs">Cancel corridor</button>
              )}
            </div>
            {!compact && e.route && (
              <ol className="mt-2 flex flex-wrap gap-1 text-xs text-slate-300" aria-label="Corridor route">
                {e.route.map((r, i) => <li key={r.intersectionId} className="rounded bg-slate-800 px-2 py-0.5">{i + 1}. {name(r.intersectionId)} - {r.phase} green</li>)}
              </ol>
            )}
            {open === e.id && (
              <div className="mt-3">
                <EmergencyRouteDialog event={e} intersections={intersections}
                  onConfirm={async (route) => { await onConfirm(e.id, route); setOpen(null); }}
                  onReject={async (reason) => { await onReject(e.id, reason); setOpen(null); }} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

import { useState } from "react";
import { validateRoute } from "@tos/shared/route";

const LABELS = { ambulance: "Ambulance", "fire engine": "Fire engine", "police vehicle": "Police vehicle" };

// Algorithm 12 dialog: the operator confirms a predefined corridor or builds a route junction by junction (only linked
// junctions can be added), or rejects the detection. The backend validates the route again before creating a corridor.
export default function EmergencyRouteDialog({ event, intersections, onConfirm, onReject }) {
  const byId = Object.fromEntries(intersections.map((i) => [i.id, i]));
  const start = byId[event.intersectionId];
  const [route, setRoute] = useState([event.intersectionId]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const check = validateRoute(route, byId, { start: event.intersectionId, approach: event.approach });
  const last = byId[route[route.length - 1]];
  const next = (last?.links || []).filter((l) => !route.includes(l.to));
  const name = (id) => byId[id]?.name || id;

  async function act(fn) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err.code || "failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section role="alertdialog" aria-label={`Emergency at ${name(event.intersectionId)}`}
      className="rounded-lg border border-red-500/60 bg-red-950/40 p-4 space-y-3">
      <h3 className="font-semibold text-red-200">
        {LABELS[event.label] || event.label} detected at {name(event.intersectionId)} ({event.approach} approach)
      </h3>
      <p className="text-xs text-red-200/70">Confidence {Math.round(event.confidence * 100)}% over consecutive frames. No signals change until you confirm a route.</p>

      {(start?.corridors || []).length > 0 && (
        <div className="space-y-1">
          <h4 className="text-xs uppercase tracking-wide text-slate-400">Predefined corridors</h4>
          {start.corridors.map((c) => (
            <button key={c.name} onClick={() => setRoute(c.route)} className="block w-full text-left rounded border border-slate-700 px-2 py-1 text-sm hover:bg-slate-800">
              {c.name}: {c.route.map(name).join(" → ")}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-1">
        <h4 className="text-xs uppercase tracking-wide text-slate-400">Route</h4>
        <ol className="flex flex-wrap gap-1 text-sm" aria-label="Route">
          {route.map((id, i) => (
            <li key={id} className="rounded bg-slate-800 px-2 py-0.5">
              {i + 1}. {name(id)}{check.ok ? ` (${check.route[i].phase} green)` : ""}
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2 text-sm">
          {next.map((l) => (
            <button key={l.to} onClick={() => setRoute([...route, l.to])} className="rounded border border-slate-700 px-2 py-0.5 hover:bg-slate-800">
              + {name(l.to)}
            </button>
          ))}
          {route.length > 1 && <button onClick={() => setRoute(route.slice(0, -1))} className="rounded border border-slate-700 px-2 py-0.5">Undo</button>}
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-red-300">Could not complete ({error}).</p>}
      <div className="flex gap-2">
        <button disabled={busy || !check.ok} onClick={() => act(() => onConfirm(route))}
          className="rounded-md bg-red-600 hover:bg-red-500 px-3 py-1 font-medium disabled:opacity-40">Confirm route and start corridor</button>
        <button disabled={busy} onClick={() => act(() => onReject("false detection"))}
          className="rounded-md border border-slate-600 px-3 py-1 text-sm">Reject (false detection)</button>
      </div>
    </section>
  );
}

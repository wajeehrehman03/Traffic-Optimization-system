import { COLOURS } from "./mapModel.js";
import SignalPanel from "../signals/SignalPanel.jsx";

const CLASS_LABELS = { car: "Cars", motorcycle: "Motorcycles", bus: "Buses", truck: "Trucks", autoRickshaw: "Auto rickshaws" };

// Live breakdown for the selected intersection: vehicles by type (VD-02) and per-lane metrics (VD-01).
export default function IntersectionSummary({ item, showName = true, now }) {
  if (!item) return <p className="text-sm text-ink-faint">Select an intersection to see vehicle types and lanes.</p>;
  const lanes = Object.entries(item.lanes || {}).sort(([a], [b]) => a.localeCompare(b));
  return (
    <section aria-label="Intersection summary" className="space-y-3">
      {showName && <h3 className="font-semibold text-ink">{item.name}</h3>}
      <SignalPanel signal={item.signal} now={now} />
      <div>
        <h4 className="text-xs uppercase tracking-wide text-ink-faint mb-1">Vehicles in view</h4>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
          {Object.entries(CLASS_LABELS).map(([key, label]) => (
            <div key={key} className="flex justify-between">
              <dt className="text-ink-muted">{label}</dt><dd className="text-ink">{item.classCounts?.[key] ?? 0}</dd>
            </div>
          ))}
        </dl>
      </div>
      {lanes.length > 0 && (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-ink-faint"><tr><th>Lane</th><th>Vehicles</th><th>Queue</th><th>Density</th></tr></thead>
          <tbody>
            {lanes.map(([id, l]) => (
              <tr key={id} className="border-t border-line">
                <td className="py-1">{id}</td><td>{l.count}</td><td>{l.queue}</td>
                <td><span className="inline-block h-2 w-2 rounded-full mr-1.5" style={{ background: COLOURS[l.colour]?.fill }} />{Math.round(l.density * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {item.source === "simulated" && <p className="text-xs text-ink-faint">Simulated feed (no camera connected).</p>}
    </section>
  );
}

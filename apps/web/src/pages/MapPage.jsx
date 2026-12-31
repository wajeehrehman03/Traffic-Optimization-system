import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import CityMap from "../map/CityMap.jsx";
import IntersectionSummary from "../map/IntersectionSummary.jsx";
import CameraViews from "../preview/CameraViews.jsx";
import { areasOf, buildMapItems, COLOURS } from "../map/mapModel.js";
import { useTrafficData } from "../map/useTrafficData.js";
import DemoBadge from "../DemoBadge.jsx";

function Legend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-300 mb-3" aria-label="Legend">
      {Object.entries(COLOURS).map(([key, c]) => (
        <li key={key} className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-full" style={{ background: c.fill }} />{c.text}
        </li>
      ))}
    </ul>
  );
}

// Dashboard home: city map with the list of intersections (DM-01).
export default function MapPage({ data, now: fixedNow, canViewCameras = false }) {
  const live = useTrafficData();
  const { intersections, states, error } = data || live;
  const [selectedId, setSelectedId] = useState(null);
  const [area, setArea] = useState("");
  const [now, setNow] = useState(() => fixedNow ?? Date.now());
  // Re-evaluate staleness even when no new documents arrive.
  useEffect(() => {
    if (fixedNow !== undefined) return undefined;
    const t = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(t);
  }, [fixedNow]);
  const areas = areasOf(intersections);
  const items = buildMapItems(intersections, states, now).filter((i) => !area || i.area === area);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem] h-[calc(100vh-7rem)]">
      <section className="min-h-[24rem]" aria-label="City map">
        <CityMap items={items} selectedId={selectedId} onSelect={setSelectedId} />
      </section>
      <aside className="bg-slate-900 border border-slate-800 rounded-lg p-4 overflow-y-auto">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="font-semibold">Intersections ({items.length})</h2>
          {areas.length > 1 && (
            <label className="text-xs text-slate-400">Area
              <select value={area} onChange={(e) => { setArea(e.target.value); setSelectedId(null); }}
                className="ml-2 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-sm text-slate-100">
                <option value="">All areas</option>
                {areas.map((a) => <option key={a}>{a}</option>)}
              </select>
            </label>
          )}
        </div>
        <Legend />
        {error && <p role="alert" className="text-sm text-red-400 mb-2">Could not load live data ({error}).</p>}
        <div className="mb-4 rounded-md border border-slate-800 p-3">
          <IntersectionSummary item={items.find((i) => i.id === selectedId)} />
          {canViewCameras && selectedId && <div className="mt-3"><CameraViews intersectionId={selectedId} /></div>}
          {selectedId && <Link to={`/intersections/${selectedId}`} className="mt-3 inline-block text-sm text-sky-400">Open detail view &rarr;</Link>}
        </div>
        <ul className="space-y-2">
          {items.map((i) => (
            <li key={i.id}>
              <button onClick={() => setSelectedId(i.id)}
                className={`w-full text-left rounded-md px-3 py-2 border ${i.id === selectedId ? "border-sky-500" : "border-slate-800"} hover:bg-slate-800`}>
                <span className="flex items-center gap-2 text-sm text-slate-100">
                  <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: i.fill }} />{i.name}<DemoBadge workerId={i.workerId} />
                </span>
                <span className="block text-xs text-slate-400">{i.id} · {i.area !== "Other" && `${i.area} · `}{i.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

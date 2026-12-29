import { useState } from "react";
import CityMap from "../map/CityMap.jsx";
import { buildMapItems } from "../map/mapModel.js";
import { useTrafficData } from "../map/useTrafficData.js";

// Dashboard home: city map with the list of intersections (DM-01).
export default function MapPage({ data }) {
  const live = useTrafficData();
  const { intersections, states, error } = data || live;
  const [selectedId, setSelectedId] = useState(null);
  const items = buildMapItems(intersections, states);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem] h-[calc(100vh-7rem)]">
      <section className="min-h-[24rem]" aria-label="City map">
        <CityMap items={items} selectedId={selectedId} onSelect={setSelectedId} />
      </section>
      <aside className="bg-slate-900 border border-slate-800 rounded-lg p-4 overflow-y-auto">
        <h2 className="font-semibold mb-3">Intersections ({items.length})</h2>
        {error && <p role="alert" className="text-sm text-red-400 mb-2">Could not load live data ({error}).</p>}
        <ul className="space-y-2">
          {items.map((i) => (
            <li key={i.id}>
              <button onClick={() => setSelectedId(i.id)}
                className={`w-full text-left rounded-md px-3 py-2 border ${i.id === selectedId ? "border-sky-500" : "border-slate-800"} hover:bg-slate-800`}>
                <span className="block text-sm text-slate-100">{i.name}</span>
                <span className="block text-xs text-slate-400">{i.id} · {i.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

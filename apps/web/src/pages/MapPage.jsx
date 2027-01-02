import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Map as MapIcon } from "lucide-react";
import CityMap, { EMERGENCY_BLUE } from "../map/CityMap.jsx";
import IntersectionSummary from "../map/IntersectionSummary.jsx";
import { useIntersectionCameras } from "../preview/CameraViews.jsx";
import CameraPlayer, { useDetections } from "../camera/CameraPlayer.jsx";
import { areasOf, buildMapItems, COLOURS } from "../map/mapModel.js";
import { useTrafficData } from "../map/useTrafficData.js";
import { signalStage } from "../signals/signalModel.js";
import { watch } from "../data.js";
import DemoBadge from "../DemoBadge.jsx";
import { inputClass } from "../ui/index.jsx";

const OPEN_EMERGENCY = ["PENDING_ROUTE", "ROUTE_CONFIRMED", "ACTIVE"];
const OPEN_ALERT = ["ACTIVE", "ACKNOWLEDGED"];
const LIGHT = { GREEN: "#22c55e", YELLOW: "#facc15", ALL_RED: "#ef4444", WAITING: "#64748b" };
export const LAYERS = [["cameras", "Cameras"], ["signals", "Signal phases"], ["incidents", "Incidents and blockages"], ["emergencies", "Emergency routes"]];

function Legend() {
  return (
    <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted" aria-label="Legend">
      {Object.entries(COLOURS).map(([key, c]) => (
        <li key={key} className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-full" style={{ background: c.fill }} />{c.text}</li>
      ))}
      <li className="flex items-center gap-1.5"><span className="inline-block h-1 w-4 rounded" style={{ background: EMERGENCY_BLUE }} />Emergency route</li>
    </ul>
  );
}

// Open incidents, emergencies and cameras for the map layers (Amplify Data subscriptions).
function useMapLayers() {
  const [cameras, setCameras] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [emergencies, setEmergencies] = useState([]);
  useEffect(() => {
    const u = [watch("Camera", {}, setCameras, () => {}), watch("AnomalyAlert", { where: (a) => OPEN_ALERT.includes(a.status) }, setIncidents, () => {}),
      watch("EmergencyEvent", { where: (e) => OPEN_EMERGENCY.includes(e.status) }, setEmergencies, () => {})];
    return () => u.forEach((f) => f());
  }, []);
  return { cameras, incidents, emergencies };
}

// Video preview of the selected junction's demo camera with the AI overlay (staff only).
function JunctionPreview({ intersectionId }) {
  const cam = useIntersectionCameras(intersectionId).find((c) => c.demoVideo && !/^https?:/.test(c.demoVideo));
  const detections = useDetections(cam?.demoVideo);
  return cam ? <CameraPlayer camera={cam} detections={detections} overlay compact /> : null;
}

// City map (DM-01, KAN-195): congestion on a four-level scale, camera, signal, incident and emergency-route layers,
// and the selected junction's stats with its camera preview.
export default function MapPage({ data, now: fixedNow, canViewCameras = false, layersData }) {
  const live = useTrafficData();
  const liveLayers = useMapLayers();
  const { intersections, states, error } = data || live;
  const { cameras, incidents, emergencies } = layersData || liveLayers;
  const [selectedId, setSelectedId] = useState(null);
  const [area, setArea] = useState("");
  const [layers, setLayers] = useState({ cameras: true, signals: true, incidents: true, emergencies: true });
  const [now, setNow] = useState(() => fixedNow ?? Date.now());
  // Re-evaluate staleness and signal stages even when no new records arrive.
  useEffect(() => {
    if (fixedNow !== undefined) return undefined;
    const t = setInterval(() => setNow(Date.now()), 2_000);
    return () => clearInterval(t);
  }, [fixedNow]);
  const areas = areasOf(intersections);
  const items = buildMapItems(intersections, states, now).filter((i) => !area || i.area === area);
  const signals = useMemo(() => Object.fromEntries(items.filter((i) => i.colour !== "stale").map((i) => {
    const s = signalStage(i.signal, now);
    return s ? [i.id, { phase: s.phase, light: LIGHT[s.stage] || "#64748b" }] : null;
  }).filter(Boolean)), [items, now]);
  const selected = items.find((i) => i.id === selectedId);

  return (
    <div className="grid h-[calc(100vh-8.5rem)] gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="min-h-[24rem] overflow-hidden rounded-xl border border-line" aria-label="City map">
        <CityMap items={items} selectedId={selectedId} onSelect={setSelectedId} layers={layers} cameras={canViewCameras ? cameras : []}
          incidents={incidents} emergencies={emergencies} signals={signals} />
      </section>
      <aside className="overflow-y-auto rounded-xl border border-line bg-panel p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-semibold"><MapIcon size={16} className="text-accent" aria-hidden />Intersections ({items.length})</h2>
          {areas.length > 1 && (
            <label className="text-xs text-ink-muted">Area
              <select value={area} onChange={(e) => { setArea(e.target.value); setSelectedId(null); }} className={`${inputClass} ml-2 h-8`}>
                <option value="">All areas</option>
                {areas.map((a) => <option key={a}>{a}</option>)}
              </select>
            </label>
          )}
        </div>
        <Legend />
        <p className="mb-1 text-[11px] text-ink-faint">Cameras and signal phases appear when you zoom in.</p>
        <fieldset className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label="Map layers">
          {LAYERS.filter(([k]) => canViewCameras || k !== "cameras").map(([k, label]) => (
            <label key={k} className="flex items-center gap-1.5 text-ink-muted">
              <input type="checkbox" checked={layers[k]} onChange={(e) => setLayers((l) => ({ ...l, [k]: e.target.checked }))} className="accent-[var(--color-accent)]" />{label}
            </label>
          ))}
        </fieldset>
        {error && <p role="alert" className="mb-2 text-sm text-crit">Could not load live data ({error}).</p>}
        <div className="mb-4 space-y-3 rounded-lg border border-line bg-raised/30 p-3">
          <IntersectionSummary item={selected} />
          {canViewCameras && selectedId && <JunctionPreview intersectionId={selectedId} />}
          {selectedId && <Link to={`/intersections/${selectedId}`} className="inline-block text-sm text-accent">Open detail view &rarr;</Link>}
        </div>
        <ul className="space-y-1.5">
          {items.map((i) => (
            <li key={i.id}>
              <button onClick={() => setSelectedId(i.id)}
                className={`w-full rounded-lg border px-3 py-2 text-left ${i.id === selectedId ? "border-accent bg-accent/5" : "border-line hover:bg-raised"}`}>
                <span className="flex items-center gap-2 text-sm"><span className="inline-block size-2.5 rounded-full" style={{ background: i.fill }} />{i.name}<DemoBadge workerId={i.workerId} /></span>
                <span className="block text-xs text-ink-faint">{i.id} · {i.area !== "Other" && `${i.area} · `}{i.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Cctv, Cpu, Grid2x2, Grid3x3, Search, Siren, Square } from "lucide-react";
import { byId, watch } from "../data.js";
import { useTrafficData } from "../map/useTrafficData.js";
import LivePreview from "../preview/LivePreview.jsx";
import { Badge, Card, EmptyState, PageHeader, inputClass, trafficLevel } from "../ui/index.jsx";
import CameraPlayer, { useDetections, useEmergencyRule } from "./CameraPlayer.jsx";
import RaiseEmergency from "./RaiseEmergency.jsx";
import { CLASS_STYLE, GROUPS, statsAt } from "./overlay.js";

const millis = (t) => (typeof t === "number" ? t : t?.toMillis?.() ?? (typeof t === "string" ? Date.parse(t) : null));
const ago = (ms, now) => (ms ? `${Math.max(0, Math.round((now - ms) / 1000))} s ago` : "–");
const HEALTH = { ACTIVE: ["ok", "Online"], PENDING: ["warn", "Pending"], OFFLINE: ["crit", "Offline"], ERROR: ["crit", "Error"] };
// A failure report (OFFLINE/ERROR) wins over "Demo feed", so Demo Mode's camera_failure is visible here (KAN-201).
export const cameraHealth = (c) => (c.status === "OFFLINE" || c.status === "ERROR" ? HEALTH[c.status]
  : c.scheme === "demo" && c.demoVideo ? ["demo", "Demo feed"] : HEALTH[c.status] || ["neutral", c.status || "Unknown"]);

// What each demo clip shows, so the operator knows which camera demonstrates what (KAN-205).
export const SCENARIO = { emergency: ["crit", "Emergency vehicle"], heavy: ["high", "Heavy traffic"], normal: ["neutral", "Normal traffic"],
  night: ["accent", "Night"] };

const GROUP_LABEL = { car: "Cars", motorcycle: "Motorcycles", bus: "Buses", truck: "Trucks", emergency: "Emergency", other: "Other" };
const GROUP_COLOUR = { car: CLASS_STYLE.car.colour, motorcycle: CLASS_STYLE.motorcycle.colour, bus: CLASS_STYLE.bus.colour,
  truck: CLASS_STYLE.truck.colour, emergency: CLASS_STYLE.ambulance.colour, other: CLASS_STYLE["auto rickshaw"].colour };

export function filterCameras(cameras, intersections, { query = "", area = "", status = "" }) {
  const byInt = Object.fromEntries(intersections.map((i) => [i.id, i]));
  const q = query.trim().toLowerCase();
  return cameras.filter((c) => {
    const i = byInt[c.intersectionId];
    if (area && i?.area !== area) return false;
    if (status && cameraHealth(c)[1] !== status) return false;
    return !q || [c.id, c.name, i?.name, i?.area].some((v) => v?.toLowerCase().includes(q));
  });
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

function Row({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-medium tabular">{children}</dd>
    </div>
  );
}

// Live analytics for the selected clip, following playback (values derived from the model's detections).
function AnalyticsPanel({ camera, detections, frame, emergencyRule }) {
  const s = statsAt(detections, frame, emergencyRule);
  if (!detections) return <Card title="AI video analytics"><EmptyState icon={Cpu} title="No detections for this feed">This camera has no precomputed model output.</EmptyState></Card>;
  const max = Math.max(1, ...GROUPS.map((g) => s.perGroup[g]));
  return (
    <Card title="AI video analytics" subtitle={`${detections.model} · ${detections.tracker} · frame ${frame + 1}/${detections.frameCount}`}>
      <div className="grid grid-cols-3 gap-2 text-center">
        <Metric label="In frame" value={s.inFrame} />
        <Metric label="Active tracks" value={s.activeTracks} />
        <Metric label="Mean confidence" value={s.meanConfidence != null ? `${s.meanConfidence}%` : "–"} />
        <Metric label="Unique vehicles" value={s.uniqueSoFar} />
        <Metric label="Line crossings" value={s.crossings} />
        <Metric label="Vehicles / min" value={s.vehiclesPerMinute} />
      </div>
      <div className="mt-4 space-y-1.5" aria-label="Vehicles detected by class">
        {GROUPS.map((g) => (
          <div key={g} className="flex items-center gap-2 text-xs">
            <span className="w-24 text-ink-muted">{GROUP_LABEL[g]}</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-raised">
              <div className="h-full rounded-full transition-all duration-300" style={{ width: `${(s.perGroup[g] / max) * 100}%`, background: GROUP_COLOUR[g] }} />
            </div>
            <span className="w-6 text-right tabular">{s.perGroup[g]}</span>
          </div>
        ))}
      </div>
      {s.emergencyInFrame && <p className="mt-3 flex items-center gap-2 rounded-lg border border-crit/40 bg-crit/10 px-3 py-2 text-sm text-crit"><Siren size={15} aria-hidden />Emergency vehicle in frame</p>}
      {s.emergencyInFrame && <RaiseEmergency camera={camera} detection={s.emergency} />}
      {!s.emergencyInFrame && s.emergencyCandidates > 0 && (
        <p className="mt-3 text-xs text-ink-faint">{s.emergencyCandidates} emergency-class {s.emergencyCandidates === 1 ? "box" : "boxes"} (dashed) not confirmed - confirmation needs at least {Math.round((emergencyRule?.threshold ?? 0.5) * 100)} % for {emergencyRule?.frames ?? 3} frames in a row (EV-03 rule)</p>
      )}
      <div className="mt-4 rounded-lg border border-line bg-raised/50 p-3 text-xs">
        <p className="mb-1 font-medium text-ink">Inference performance (measured)</p>
        <p className="text-ink-muted tabular">{detections.timing.meanMs} ms/frame mean · p95 {detections.timing.p95Ms} ms · {detections.timing.fps} FPS · {detections.imgsz} px</p>
        <p className="mt-1 text-ink-faint">Measured when the clip was processed offline ({detections.device}). Confidence is the model's score per box, not accuracy - see Model performance.</p>
      </div>
    </Card>
  );
}

function Metric({ label, value }) {
  return (
    <div className="rounded-lg border border-line bg-raised/50 px-2 py-2">
      <p className="text-lg font-semibold tabular">{value}</p>
      <p className="text-[11px] text-ink-faint">{label}</p>
    </div>
  );
}

function CameraTile({ camera, intersection, state, onSelect, selected }) {
  const level = trafficLevel(state?.density);
  const [tone, label] = cameraHealth(camera);
  return (
    <button type="button" onClick={() => onSelect(camera.id)} aria-label={`Open ${camera.id}`}
      className={`overflow-hidden rounded-xl border bg-panel text-left transition-colors ${selected ? "border-accent" : "border-line hover:border-ink-faint"}`}>
      {camera.demoVideo ? <CameraPlayer camera={camera} detections={null} overlay={false} compact />
        : <div className="grid aspect-video place-items-center bg-black text-xs text-ink-faint">Live camera - open to view</div>}
      <div className="flex items-center justify-between gap-2 p-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{intersection?.name || camera.intersectionId}</p>
          <p className="truncate text-xs text-ink-faint">{camera.id} · {camera.approach} approach</p>
          {SCENARIO[camera.demoScenario] && <Badge tone={SCENARIO[camera.demoScenario][0]} className="mt-1">{SCENARIO[camera.demoScenario][1]}</Badge>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Badge tone={tone} dot>{label}</Badge>
          <Badge tone={level.tone}>{level.label}</Badge>
        </div>
      </div>
    </button>
  );
}

// PID7 camera monitoring (VD-04, KAN-189): control-room grid of every camera with search and filters, and a single
// view with the AI overlay, camera details and live analytics.
export default function ControlRoomPage() {
  const [cameras, setCameras] = useState(null);
  useEffect(() => watch("Camera", { sort: byId }, setCameras, () => setCameras([])), []);
  const { intersections, states } = useTrafficData();
  const [filters, setFilters] = useState({ query: "", area: "", status: "" });
  const [layout, setLayout] = useState(9);
  const [page, setPage] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [overlay, setOverlay] = useState(true);
  const [frame, setFrame] = useState(0);
  const now = useNow();

  const byInt = useMemo(() => Object.fromEntries(intersections.map((i) => [i.id, i])), [intersections]);
  const areas = useMemo(() => [...new Set(intersections.map((i) => i.area).filter(Boolean))].sort(), [intersections]);
  const shown = useMemo(() => filterCameras(cameras || [], intersections, filters), [cameras, intersections, filters]);
  const selected = (cameras || []).find((c) => c.id === selectedId) || null;
  const detections = useDetections(selected?.demoVideo);
  const onFrame = useCallback((i) => setFrame(i), []);
  useEffect(() => setFrame(0), [selectedId]);
  const set = (k) => (e) => { setPage(0); setFilters((f) => ({ ...f, [k]: e.target.value })); };
  const pages = Math.max(1, Math.ceil(shown.length / layout));
  const current = Math.min(page, pages - 1);

  const int = selected ? byInt[selected.intersectionId] : null;
  const state = selected ? states[selected.intersectionId] : null;
  const level = trafficLevel(state?.density);
  const emergencyRule = useEmergencyRule();
  const stats = statsAt(detections, frame, emergencyRule);

  return (
    <div>
      <PageHeader icon={Cctv} title="Camera monitoring" subtitle={`${shown.length} of ${(cameras || []).length} cameras · demo feeds play licensed stock footage with precomputed YOLOE detections`}
        actions={selected && <button onClick={() => setSelectedId(null)} className="text-sm text-accent hover:underline">Back to grid</button>} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative">
          <span className="sr-only">Search cameras</span>
          <Search size={15} className="pointer-events-none absolute left-2.5 top-2.5 text-ink-faint" aria-hidden />
          <input value={filters.query} onChange={set("query")} placeholder="Search camera, intersection, area" className={`${inputClass} w-72 pl-8`} />
        </label>
        <select aria-label="Area" value={filters.area} onChange={set("area")} className={inputClass}>
          <option value="">All areas</option>
          {areas.map((a) => <option key={a}>{a}</option>)}
        </select>
        <select aria-label="Camera status" value={filters.status} onChange={set("status")} className={inputClass}>
          <option value="">All statuses</option>
          {["Demo feed", "Online", "Pending", "Offline"].map((s) => <option key={s}>{s}</option>)}
        </select>
        {!selected && (
          <div className="ml-auto flex rounded-lg border border-line p-0.5" role="group" aria-label="Grid size">
            {[[1, Square], [4, Grid2x2], [9, Grid3x3]].map(([n, Icon]) => (
              <button key={n} onClick={() => { setLayout(n); setPage(0); }} aria-pressed={layout === n} aria-label={`${n} per view`}
                className={`grid size-8 place-items-center rounded-md ${layout === n ? "bg-raised text-accent" : "text-ink-muted hover:text-ink"}`}><Icon size={15} /></button>
            ))}
          </div>
        )}
      </div>

      {cameras === null ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton aspect-video" />)}</div>
      ) : !shown.length ? (
        <Card><EmptyState icon={Cctv} title="No cameras match">Change the search or filters.</EmptyState></Card>
      ) : selected ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-4">
            {selected.demoVideo
              ? <CameraPlayer camera={selected} detections={detections} overlay={overlay} onToggleOverlay={() => setOverlay((o) => !o)} onFrame={onFrame} />
              : <LivePreview camera={selected} />}
            <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted" aria-label="Overlay legend">
              {GROUPS.map((g) => <span key={g} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: GROUP_COLOUR[g] }} />{GROUP_LABEL[g]}</span>)}
              <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t border-dashed border-accent" />Counting line</span>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Switch camera">
              {shown.map((c) => (
                <button key={c.id} onClick={() => setSelectedId(c.id)} aria-pressed={c.id === selectedId}
                  className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs ${c.id === selectedId ? "border-accent text-accent" : "border-line text-ink-muted hover:text-ink"}`}>{c.id}</button>
              ))}
            </div>
          </div>
          <div className="space-y-4">
            <Card title="Camera details" subtitle={int ? `${int.name} · ${int.area}` : selected.intersectionId}>
              <dl className="divide-y divide-line">
                <Row label="Camera">{selected.id}</Row>
                <Row label="Name">{selected.name || `${int?.name || selected.intersectionId} ${selected.approach}`}</Row>
                <Row label="Status"><Badge tone={cameraHealth(selected)[0]} dot>{cameraHealth(selected)[1]}</Badge></Row>
                <Row label="Timestamp">{new Date(now).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour12: false })}</Row>
                <Row label="Playback">{detections ? `${Math.round(detections.fps)} FPS · ${detections.width}×${detections.height}` : "–"}</Row>
                <Row label="Vehicles in frame">{stats ? stats.inFrame : "–"}</Row>
                <Row label="Detection confidence">{stats?.meanConfidence != null ? `${stats.meanConfidence}%` : "–"}</Row>
                <Row label="Emergency vehicle">{stats?.emergencyInFrame ? <Badge tone="crit">Detected</Badge> : "None"}</Row>
              </dl>
            </Card>
            <Card title="Intersection state" subtitle="Live, from the traffic feed for this junction">
              <dl className="divide-y divide-line">
                <Row label="Traffic density">{state?.density != null ? `${Math.round(state.density * 100)}%` : "–"}</Row>
                <Row label="Congestion"><Badge tone={level.tone}>{level.label}</Badge></Row>
                <Row label="Last updated"><span className="flex items-center gap-1.5"><Activity size={13} className="text-ok" aria-hidden />{ago(millis(state?.updatedAt), now)}</span></Row>
              </dl>
            </Card>
            <AnalyticsPanel camera={selected} detections={detections} frame={frame} emergencyRule={emergencyRule} />
          </div>
        </div>
      ) : (
        <>
          <div className={`grid gap-4 ${layout === 1 ? "mx-auto max-w-5xl grid-cols-1" : layout === 4 ? "md:grid-cols-2" : "md:grid-cols-2 xl:grid-cols-3"}`}>
            {shown.slice(current * layout, current * layout + layout).map((c) => (
              <CameraTile key={c.id} camera={c} intersection={byInt[c.intersectionId]} state={states[c.intersectionId]} onSelect={setSelectedId} selected={false} />
            ))}
          </div>
          {pages > 1 && (
            <nav aria-label="Camera pages" className="mt-4 flex items-center justify-center gap-3 text-sm">
              <button onClick={() => setPage(current - 1)} disabled={current === 0} className="rounded-lg border border-line px-3 py-1.5 disabled:opacity-40">Previous</button>
              <span className="text-ink-muted tabular">Page {current + 1} of {pages}</span>
              <button onClick={() => setPage(current + 1)} disabled={current >= pages - 1} className="rounded-lg border border-line px-3 py-1.5 disabled:opacity-40">Next</button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

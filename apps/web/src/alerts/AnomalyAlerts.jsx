import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, CircleDot, Eye, Search, ShieldAlert, X } from "lucide-react";
import { newest, watch } from "../data.js";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import DemoBadge from "../DemoBadge.jsx";
import { useMediaUrl } from "../media.js";
import { Badge, Button, Card, EmptyState, inputClass, useToast } from "../ui/index.jsx";

export const OPEN = ["ACTIVE", "ACKNOWLEDGED"];
export const TYPE_LABEL = { CONGESTION: "Congestion", BREAKDOWN: "Breakdown", ACCIDENT: "Suspected accident", DATA_QUALITY: "Camera / data problem",
  STATIONARY_VEHICLE: "Stationary vehicle", WRONG_WAY: "Wrong-way driving", SUDDEN_DROP: "Sudden traffic drop", ROAD_BLOCKAGE: "Road blockage" };
const SEVERITY_TONE = { HIGH: "crit", MEDIUM: "high", LOW: "warn" };
const RULE_SOURCE = { robust_z: "Statistical rule (robust z-score on lane density)", stationary_vehicle: "Tracking rule (vehicle stationary near the stop line)",
  no_frames: "Camera health rule (no frames received)", queue_growth: "Queue growth rule", wrong_way: "Tracking rule (movement against the lane direction)",
  sudden_drop: "Statistical rule (flow dropped below baseline)", blockage: "Tracking rule (lane occupied without movement)" };
const ms = (ts) => ts?.toMillis?.() ?? (typeof ts === "string" ? Date.parse(ts) : ts) ?? null;
const fmt = (ts) => { const v = ms(ts); return v ? new Date(v).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour12: false }) : "-"; };
const fmtFull = (ts) => { const v = ms(ts); return v ? new Date(v).toLocaleString("en-GB", { timeZone: "Asia/Karachi", hour12: false }) : "-"; };
export const incidentId = (a) => `INC-${a.id.replace(/[^a-z0-9]/gi, "").slice(-6).toUpperCase()}`;

// Plain-language description of an incident from its type and the detector's details.
export function describe(a) {
  const d = a.details || {};
  const where = `${a.intersectionName || a.intersectionId}${a.laneId ? ` lane ${a.laneId}` : ""}`;
  switch (a.type) {
    case "CONGESTION": return `Density on ${where} rose to ${d.density != null ? `${Math.round(d.density * 100)}%` : "an unusual level"}${d.z ? ` (robust z ${d.z})` : ""}.`;
    case "BREAKDOWN": case "STATIONARY_VEHICLE": return `A vehicle has been stationary on ${where}${d.stationaryS ? ` for ${d.stationaryS} s` : ""}${d.toStopLine ? `, ${d.toStopLine} m from the stop line` : ""}.`;
    case "ACCIDENT": return `Possible collision on ${where}${d.lanesBlocked ? `, ${d.lanesBlocked} lane blocked` : ""}${d.stationaryS ? `, vehicles stopped ${d.stationaryS} s` : ""}.`;
    case "DATA_QUALITY": return `The camera at ${a.intersectionName || a.intersectionId} stopped delivering frames${d.windowsWithoutFrames ? ` for ${d.windowsWithoutFrames} windows` : ""}.`;
    case "WRONG_WAY": return `A vehicle moved against the lane direction on ${where}.`;
    case "SUDDEN_DROP": return `Traffic on ${where} fell sharply below its usual level.`;
    case "ROAD_BLOCKAGE": return `${where} is occupied without movement - the lane appears blocked.`;
    default: return `${TYPE_LABEL[a.type] || a.type} at ${where}.`;
  }
}

// Open anomaly alerts through an Amplify Data subscription; every session sees changes live.
export function useAnomalies() {
  const [state, setState] = useState({ alerts: [], error: null });
  useEffect(() => {
    return watch("AnomalyAlert", { where: (a) => OPEN.includes(a.status), sort: newest("detectedAt"), limit: 100 },
      (alerts) => setState({ alerts, error: null }), (code) => setState({ alerts: [], error: code }));
  }, []);
  return state;
}

// AD-02 alert centre list: acknowledge and resolve (ADMIN/OPERATOR); REPORTER sees the list only. Rows open the
// incident detail (click or Enter).
export function AnomalyList({ alerts, canAct, onAction, onSelect, selectedId, me }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  if (!alerts.length) return <p className="text-sm text-ink-muted">No open traffic alerts.</p>;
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
  const who = (uid) => (me && uid === me ? "you" : uid);
  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-sm text-crit">Could not update the alert ({error}).</p>}
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-sm" aria-label="Traffic alerts">
          <thead className="bg-raised text-left text-xs uppercase tracking-wide text-ink-faint">
            <tr><th className="px-3 py-2">Incident</th><th className="px-3 py-2">Detected</th><th className="px-3 py-2">Severity</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Location</th><th className="px-3 py-2">Status</th><th className="px-3 py-2" /></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {alerts.map((a) => (
              <tr key={a.id} data-status={a.status} tabIndex={onSelect ? 0 : undefined} aria-selected={selectedId === a.id}
                onClick={() => onSelect?.(a.id)} onKeyDown={(e) => e.key === "Enter" && onSelect?.(a.id)}
                className={`${onSelect ? "cursor-pointer" : ""} ${selectedId === a.id ? "bg-accent/5" : "hover:bg-raised/60"}`}>
                <td className="px-3 py-2 font-mono text-xs text-ink-muted">{incidentId(a)}</td>
                <td className="px-3 py-2 tabular">{fmt(a.detectedAt)}</td>
                <td className="px-3 py-2"><Badge tone={SEVERITY_TONE[a.severity] || "neutral"}>{a.severity}</Badge></td>
                <td className="px-3 py-2">{TYPE_LABEL[a.type] || a.type}<DemoBadge workerId={a.workerId} /><span className="block text-xs text-ink-faint">{a.rule}</span></td>
                <td className="px-3 py-2">{a.intersectionName}{a.laneId ? ` · lane ${a.laneId}` : ""}</td>
                <td className="px-3 py-2">{a.status === "ACKNOWLEDGED" ? `Acknowledged by ${who(a.acknowledgedBy)}` : "Active"}</td>
                <td className="space-x-2 whitespace-nowrap px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                  {canAct && a.status === "ACTIVE" && (
                    <button disabled={!!busy} onClick={() => act(a.id, "acknowledge")} className="rounded-md border border-line px-2 py-1 text-xs hover:bg-raised">Acknowledge</button>
                  )}
                  {canAct && (
                    <button disabled={!!busy} onClick={() => act(a.id, "resolve")} className="rounded-md border border-ok/50 px-2 py-1 text-xs text-ok hover:bg-ok/10">Resolve</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Camera view for the incident's camera (demo clip); a live view, not a recorded evidence frame.
function EvidenceView({ cameraId, cameras }) {
  const cam = cameras.find((c) => c.id === cameraId);
  const { url } = useMediaUrl(cam?.demoVideo);
  if (!cam) return <p className="text-xs text-ink-faint">No camera linked to this incident.</p>;
  return (
    <figure className="space-y-1">
      {url ? <video src={url} muted playsInline preload="metadata" controls className="aspect-video w-full rounded-lg border border-line bg-black object-cover" aria-label={`Camera ${cameraId}`} />
        : <p className="text-xs text-ink-faint">No video for {cameraId}.</p>}
      <figcaption className="text-[11px] text-ink-faint">{cameraId} · camera view (demo feed), not a recorded evidence frame</figcaption>
    </figure>
  );
}

// Incident detail: id, type, location, camera, time, severity, description, detection source, status, evidence
// and resolution history, with acknowledge / resolve-with-note actions (KAN-192).
export function IncidentDetail({ alert: a, canAct, onAction, onClose, cameras, me }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (!a) return null;
  const run = async (action) => {
    setBusy(true);
    try {
      await onAction(a.id, action, note.trim() || undefined);
      toast.push({ tone: "ok", text: `${incidentId(a)} ${action === "resolve" ? "resolved" : "acknowledged"}` });
      setNote("");
    } catch (err) {
      toast.push({ tone: "error", text: `Could not update ${incidentId(a)} (${err.code || "failed"})` });
    } finally {
      setBusy(false);
    }
  };
  const history = [["Detected", a.detectedAt, a.workerId?.startsWith("demo-") ? "demo scenario" : "detector"],
    ["Acknowledged", a.acknowledgedAt, a.acknowledgedBy && (a.acknowledgedBy === me ? "you" : a.acknowledgedBy)],
    ["Resolved", a.resolvedAt, a.resolvedBy && (a.resolvedBy === me ? "you" : a.resolvedBy)]].filter(([, at]) => ms(at));
  return (
    <Card title={`${incidentId(a)} · ${TYPE_LABEL[a.type] || a.type}`} subtitle={`${a.intersectionName || a.intersectionId}${a.laneId ? ` · lane ${a.laneId}` : ""}`}
      actions={<button onClick={onClose} aria-label="Close incident" className="text-ink-faint hover:text-ink"><X size={16} /></button>} aria-label="Incident detail">
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap gap-2"><Badge tone={SEVERITY_TONE[a.severity] || "neutral"}>{a.severity}</Badge><Badge tone={a.status === "ACTIVE" ? "crit" : "warn"} dot>{a.status.toLowerCase()}</Badge><DemoBadge workerId={a.workerId} /></div>
        <p>{describe(a)}</p>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
          <dt className="text-ink-faint">Detected</dt><dd>{fmtFull(a.detectedAt)}</dd>
          <dt className="text-ink-faint">Camera</dt><dd>{a.cameraId || "–"}</dd>
          <dt className="text-ink-faint">Detection source</dt><dd>{RULE_SOURCE[a.rule] || a.rule}</dd>
          <dt className="text-ink-faint">Reported by</dt><dd>{a.workerId || "–"}</dd>
        </dl>
        <EvidenceView cameraId={a.cameraId} cameras={cameras} />
        <div>
          <p className="mb-2 text-xs font-medium text-ink-muted">Resolution history</p>
          <ol className="space-y-2 border-l border-line pl-4">
            {history.map(([label, at, by]) => (
              <li key={label} className="relative text-xs"><span className="absolute -left-[21px] top-0.5 size-2.5 rounded-full border-2 border-canvas bg-accent" />
                <span className="font-medium">{label}</span> · {fmtFull(at)}{by ? ` · ${by}` : ""}</li>
            ))}
            {a.note && <li className="text-xs text-ink-muted">Note: {a.note}</li>}
          </ol>
        </div>
        {canAct && OPEN.includes(a.status) && (
          <div className="space-y-2">
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Note (optional), e.g. tow truck dispatched" className={`${inputClass} w-full`} aria-label="Incident note" />
            <div className="flex gap-2">
              {a.status === "ACTIVE" && <Button size="sm" icon={Eye} disabled={busy} onClick={() => run("acknowledge")}>Acknowledge incident</Button>}
              <Button size="sm" variant="primary" icon={CheckCircle2} disabled={busy} onClick={() => run("resolve")}>Resolve incident</Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

// Filters on the open incidents: text search, type, severity and status.
export function filterIncidents(alerts, { query = "", type = "", severity = "", status = "" }) {
  const q = query.trim().toLowerCase();
  return alerts.filter((a) => (!type || a.type === type) && (!severity || a.severity === severity) && (!status || a.status === status)
    && (!q || [incidentId(a), a.intersectionName, a.intersectionId, a.cameraId, TYPE_LABEL[a.type], a.laneId].some((v) => v?.toLowerCase().includes(q))));
}

export default function AnomalyAlerts() {
  const { profile, getToken } = useAuth();
  const { alerts, error } = useAnomalies();
  const [cameras, setCameras] = useState([]);
  useEffect(() => watch("Camera", {}, setCameras, () => setCameras([])), []);
  const [filters, setFilters] = useState({ query: "", type: "", severity: "", status: "" });
  const [selectedId, setSelectedId] = useState(null);
  const shown = useMemo(() => filterIncidents(alerts, filters), [alerts, filters]);
  const selected = alerts.find((a) => a.id === selectedId) || null;
  const canAct = ["ADMIN", "OPERATOR"].includes(profile.role);
  const onAction = async (id, action, note) => apiFetch(`/anomalies/${id}/${action}`, { method: "POST", token: await getToken(), body: note ? { note } : {} });
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  if (error) return <p role="alert" className="text-sm text-crit">Could not load traffic alerts ({error}).</p>;
  const counts = { open: alerts.length, high: alerts.filter((a) => a.severity === "HIGH").length, ack: alerts.filter((a) => a.status === "ACKNOWLEDGED").length };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="crit"><ShieldAlert size={12} aria-hidden />{counts.open} open</Badge>
        <Badge tone="high">{counts.high} high severity</Badge>
        <Badge tone="warn"><CircleDot size={12} aria-hidden />{counts.ack} acknowledged</Badge>
        <div className="ml-auto flex flex-wrap gap-2">
          <label className="relative"><span className="sr-only">Search incidents</span>
            <Search size={15} className="pointer-events-none absolute left-2.5 top-2.5 text-ink-faint" aria-hidden />
            <input value={filters.query} onChange={set("query")} placeholder="Search incident, junction, camera" className={`${inputClass} w-60 pl-8`} /></label>
          <select aria-label="Incident type" value={filters.type} onChange={set("type")} className={inputClass}><option value="">All types</option>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select aria-label="Severity" value={filters.severity} onChange={set("severity")} className={inputClass}><option value="">All severities</option>{["HIGH", "MEDIUM", "LOW"].map((s) => <option key={s}>{s}</option>)}</select>
          <select aria-label="Status" value={filters.status} onChange={set("status")} className={inputClass}><option value="">Active + acknowledged</option><option value="ACTIVE">Active</option><option value="ACKNOWLEDGED">Acknowledged</option></select>
        </div>
      </div>
      <div className={`grid gap-4 ${selected ? "xl:grid-cols-[minmax(0,1fr)_24rem]" : ""}`}>
        <div className="min-w-0">
          {alerts.length && !shown.length ? <EmptyState icon={Search} title="No incidents match the filters" />
            : <AnomalyList alerts={shown} canAct={canAct} onAction={onAction} onSelect={setSelectedId} selectedId={selectedId} me={profile.uid} />}
        </div>
        {selected && <IncidentDetail alert={selected} canAct={canAct} onAction={onAction} onClose={() => setSelectedId(null)} cameras={cameras} me={profile.uid} />}
      </div>
    </div>
  );
}

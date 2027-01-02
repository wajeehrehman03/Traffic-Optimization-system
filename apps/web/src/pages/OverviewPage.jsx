import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, AlertTriangle, BrainCircuit, Cctv, CheckCircle2, Clock, Gauge, LayoutDashboard, Radio, Siren, TrafficCone, Waypoints } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { byId, watch } from "../data.js";
import CameraPlayer, { useDetections } from "../camera/CameraPlayer.jsx";
import { Badge, Card, EmptyState, ErrorState, PageHeader, Stat, trafficLevel } from "../ui/index.jsx";

export const REFRESH_MS = 30_000;
const LEVEL_FILL = { normal: "#22c55e", moderate: "#eab308", heavy: "#f97316", severe: "#ef4444", none: "#475569" };
const CLASS_LABEL = { car: "Cars", motorcycle: "Motorcycles", autoRickshaw: "Auto rickshaws", bus: "Buses", truck: "Trucks" };
const CLASS_FILL = { car: "#3b82f6", motorcycle: "#eab308", autoRickshaw: "#22c55e", bus: "#a855f7", truck: "#f97316" };
const SOURCE_LABEL = { ADAPTIVE: "Adaptive", MANUAL: "Manual override", EMERGENCY: "Emergency priority", FIXED_FALLBACK: "Fixed fallback" };
const SEVERITY_TONE = { HIGH: "crit", MEDIUM: "high", LOW: "warn" };
const fmt = (n) => (n == null ? null : n.toLocaleString("en-US"));
const hhmm = (ms) => new Date(ms).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit", hour12: false });
const axis = { stroke: "#66758c", fontSize: 11, tickLine: false, axisLine: false };
const tooltipStyle = { contentStyle: { background: "#111827", border: "1px solid #233047", borderRadius: 8, fontSize: 12 }, labelStyle: { color: "#e6edf7" } };

export function useOverview() {
  const { getToken } = useAuth();
  const [state, setState] = useState({ data: null, error: null });
  const load = useCallback(async () => {
    try {
      setState({ data: await apiFetch("/overview", { token: await getToken() }), error: null });
    } catch (err) {
      setState((s) => ({ data: s.data, error: err.code || "overview_failed" }));
    }
  }, [getToken]);
  useEffect(() => {
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);
  return { ...state, reload: load };
}

// Three previews with different clips: the emergency camera first, then heavy and night/normal scenes (KAN-205).
export function featuredCameras(cameras, n = 3) {
  const order = ["emergency", "heavy", "night", "normal"];
  const rank = (c) => (order.includes(c.demoScenario) ? order.indexOf(c.demoScenario) : order.length);
  const out = [];
  for (const c of [...cameras].sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))) {
    if (out.length === n) break;
    if (!out.some((o) => o.demoVideo === c.demoVideo || (o.demoScenario && o.demoScenario === c.demoScenario))) out.push(c);
  }
  for (const c of cameras) if (out.length < n && !out.some((o) => o.demoVideo === c.demoVideo)) out.push(c);
  return out;
}

function LivePreviews() {
  const [cameras, setCameras] = useState([]);
  useEffect(() => watch("Camera", { sort: byId }, (rows) => setCameras(rows.filter((c) => c.demoVideo && !/^https?:/.test(c.demoVideo)))), []);
  const picks = featuredCameras(cameras);
  return (
    <Card title="Live camera previews" subtitle="Demo feeds with the YOLOE detections overlaid" actions={<Link to="/monitoring" className="text-xs text-accent hover:underline">Open monitoring</Link>}>
      {picks.length ? <div className="grid gap-3 sm:grid-cols-3">{picks.map((c) => <PreviewTile key={c.id} camera={c} />)}</div>
        : <EmptyState icon={Cctv} title="No demo feeds configured" />}
    </Card>
  );
}

function PreviewTile({ camera }) {
  const detections = useDetections(camera.demoVideo);
  return <CameraPlayer camera={camera} detections={detections} overlay compact />;
}

// PID2 Overview dashboard (KAN-194, DM-01): network KPIs and charts from /api/overview, refreshed every 30 s.
export default function OverviewPage() {
  const { profile } = useAuth();
  const { data, error, reload } = useOverview();
  const k = data?.kpis;
  const loading = !data && !error;
  const staff = ["ADMIN", "OPERATOR"].includes(profile.role);
  const congestion = (data?.congestion || []).filter((c) => c.density != null).sort((a, b) => b.density - a.density).slice(0, 12)
    .map((c) => ({ ...c, pct: Math.round(c.density * 100), level: c.live ? trafficLevel(c.density).key : "none" }));
  const classes = Object.entries(data?.classDistribution || {}).map(([key, v]) => ({ key, label: CLASS_LABEL[key] || key, value: v }));
  const classTotal = classes.reduce((a, c) => a + c.value, 0);
  const sources = Object.entries(data?.signalSources1h || {});
  const sourceTotal = sources.reduce((a, [, v]) => a + v, 0);

  return (
    <div className="space-y-5">
      <PageHeader icon={LayoutDashboard} title="Network overview" subtitle={data ? `Updated ${hhmm(data.generatedAt)} PKT · refreshes every 30 s` : "Loading network status"} />
      {error && !data && <ErrorState title="Could not load the overview" onRetry={reload}>{error}</ErrorState>}

      <section aria-label="Key indicators" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-6">
        <Stat loading={loading} icon={Cctv} label="Active cameras" value={k && `${k.activeCameras.value}/${k.activeCameras.total}`} hint="reporting in the last 5 min" />
        <Stat loading={loading} icon={Radio} label="Active intersections" value={k && `${k.activeIntersections.value}/${k.activeIntersections.total}`} hint="data in the last 90 s" />
        <Stat loading={loading} icon={Activity} label="Vehicles (24 h)" value={fmt(k?.vehicles24h.value)} hint="from hourly aggregates" />
        <Stat loading={loading} icon={TrafficCone} label="Traffic volume" value={fmt(k?.vehiclesLastHour.value)} unit="veh/h" hint="last complete hour" />
        <Stat loading={loading} icon={Clock} label="Avg waiting time" value={k?.avgWaitEstimateS.value} unit="s" hint="estimate from current queues" />
        <Stat loading={loading} icon={Gauge} label="Avg congestion" value={k?.avgCongestionPct.value} unit="%" tone={k && trafficLevel((k.avgCongestionPct.value ?? 0) / 100).tone} hint="mean density, live junctions" />
        <Stat loading={loading} icon={Siren} label="Active emergencies" value={k?.activeEmergencies.value} tone={k?.activeEmergencies.value ? "emergency" : undefined} hint="pending, confirmed or active" />
        <Stat loading={loading} icon={AlertTriangle} label="Open incidents" value={k?.openIncidents.value} tone={k?.openIncidents.value ? "high" : undefined} hint="active or acknowledged alerts" />
        <Stat loading={loading} icon={Waypoints} label="Adaptive control" value={k?.adaptiveSharePct.value} unit="%" hint="signal changes decided adaptively (1 h)" />
        <Stat loading={loading} icon={BrainCircuit} label="Detection model mAP50" value={k && k.modelValidation.mAP50.toFixed(3)} hint={k && `${k.modelValidation.model}, measured (${k.modelValidation.source})`} />
        <Stat loading={loading} icon={Radio} label="Data availability" value={k?.dataAvailabilityPct.value} unit="%" hint="junctions reporting now" />
        <Stat loading={loading} icon={CheckCircle2} label="Resolved anomalies" value={k?.resolvedAnomalies7d.value} hint="last 7 days" />
      </section>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Traffic volume" subtitle="Vehicles per hour across all junctions, last 24 h (hourly aggregates)">
          <div className="h-64" role="img" aria-label="Traffic volume over the last 24 hours">
            <ResponsiveContainer>
              <AreaChart data={(data?.volume24h || []).map((h) => ({ ...h, label: hhmm(h.hourStartMs) }))} margin={{ left: -10, right: 8, top: 8 }}>
                <defs><linearGradient id="vol" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#22b8e6" stopOpacity={0.35} /><stop offset="100%" stopColor="#22b8e6" stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid stroke="#233047" vertical={false} />
                <XAxis dataKey="label" {...axis} interval={3} />
                <YAxis {...axis} width={48} />
                <Tooltip {...tooltipStyle} formatter={(v) => [fmt(v), "vehicles"]} />
                <Area type="monotone" dataKey="vehicles" stroke="#22b8e6" strokeWidth={2} fill="url(#vol)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Vehicle categories" subtitle="Share of vehicles counted, last 24 h">
          {classTotal ? (
            <ul className="space-y-3" aria-label="Vehicle category distribution">
              {classes.map((c) => (
                <li key={c.key}>
                  <div className="mb-1 flex justify-between text-xs"><span className="text-ink-muted">{c.label}</span><span className="tabular">{fmt(c.value)} · {Math.round((c.value / classTotal) * 100)}%</span></div>
                  <div className="h-2 rounded-full bg-raised"><div className="h-2 rounded-full" style={{ width: `${(c.value / classTotal) * 100}%`, background: CLASS_FILL[c.key] }} /></div>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No counts in the last 24 h" />}
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Congestion by intersection" subtitle="Current density, busiest 12 junctions (grey = no recent data)">
          <div className="h-72" role="img" aria-label="Congestion by intersection">
            <ResponsiveContainer>
              <BarChart data={congestion} layout="vertical" margin={{ left: 20, right: 16 }}>
                <CartesianGrid stroke="#233047" horizontal={false} />
                <XAxis type="number" domain={[0, 100]} unit="%" {...axis} />
                <YAxis type="category" dataKey="name" width={130} {...axis} />
                <Tooltip {...tooltipStyle} formatter={(v) => [`${v}%`, "density"]} />
                <Bar dataKey="pct" radius={[0, 4, 4, 0]} barSize={14}>{congestion.map((c) => <Cell key={c.id} fill={LEVEL_FILL[c.level]} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Peak hours" subtitle="Vehicles by hour of day (PKT), last 7 days (daily aggregates)">
          <div className="h-72" role="img" aria-label="Vehicles by hour of day over the last 7 days">
            <ResponsiveContainer>
              <BarChart data={data?.peakHours || []} margin={{ left: -10, right: 8, top: 8 }}>
                <CartesianGrid stroke="#233047" vertical={false} />
                <XAxis dataKey="hour" {...axis} tickFormatter={(h) => `${String(h).padStart(2, "0")}`} />
                <YAxis {...axis} width={52} />
                <Tooltip {...tooltipStyle} labelFormatter={(h) => `${String(h).padStart(2, "0")}:00-${String(h + 1).padStart(2, "0")}:00`} formatter={(v) => [fmt(v), "vehicles"]} />
                <Bar dataKey="vehicles" fill="#22b8e6" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Emergency response" subtitle="Last 7 days">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {[["Events", data?.emergencies7d.total], ["Corridors completed", data?.emergencies7d.released],
              ["Avg time to confirm route", data?.emergencies7d.avgConfirmS != null ? `${data.emergencies7d.avgConfirmS} s` : "–"],
              ["Avg corridor duration", data?.emergencies7d.avgCorridorS != null ? `${data.emergencies7d.avgCorridorS} s` : "–"]].map(([label, v]) => (
              <div key={label} className="rounded-lg border border-line bg-raised/50 p-3"><dt className="text-xs text-ink-faint">{label}</dt><dd className="mt-1 text-lg font-semibold tabular">{v ?? "–"}</dd></div>
            ))}
          </dl>
        </Card>
        <Card title="Signal control" subtitle="Who decided the phase changes, last hour">
          {sourceTotal ? (
            <ul className="space-y-3">
              {sources.map(([src, v]) => (
                <li key={src} className="flex items-center justify-between text-sm">
                  <span className="text-ink-muted">{SOURCE_LABEL[src] || src}</span>
                  <span className="flex items-center gap-2"><span className="h-2 w-24 rounded-full bg-raised"><span className="block h-2 rounded-full bg-accent" style={{ width: `${(v / sourceTotal) * 100}%` }} /></span><span className="w-10 text-right tabular">{v}</span></span>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No signal changes in the last hour">Start Demo Mode or a camera worker.</EmptyState>}
        </Card>
        <Card title="Recent alerts" actions={<Link to="/alerts" className="text-xs text-accent hover:underline">Alert centre</Link>}>
          {data?.recentAlerts?.length ? (
            <ul className="divide-y divide-line text-sm">
              {data.recentAlerts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0"><span className="block truncate">{a.type.replace("_", " ").toLowerCase()} · {a.intersectionId}</span><span className="text-xs text-ink-faint">{hhmm(a.detectedAt)} · {a.status.toLowerCase()}</span></span>
                  <Badge tone={SEVERITY_TONE[a.severity] || "neutral"}>{a.severity}</Badge>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No alerts in the last 7 days" />}
        </Card>
      </div>

      {staff && <LivePreviews />}
    </div>
  );
}

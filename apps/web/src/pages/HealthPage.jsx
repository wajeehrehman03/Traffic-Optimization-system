import { useEffect, useMemo, useState } from "react";
import { Activity, Cctv, Database, HeartPulse, Search, Server, Timer } from "lucide-react";
import { API_BASE, getOne, newest, watch } from "../data.js";
import { useTrafficData } from "../map/useTrafficData.js";
import { useSimulation } from "./SimulationPage.jsx";
import { Badge, Card, EmptyState, PageHeader, Table, inputClass } from "../ui/index.jsx";

const ms = (t) => (typeof t === "number" ? t : typeof t === "string" ? Date.parse(t) : t?.toMillis?.() ?? null);
const ago = (v, now) => {
  const t = ms(v);
  if (!t) return "never";
  const s = Math.max(0, Math.round((now - t) / 1000));
  return s < 90 ? `${s} s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`;
};
const fmt = (v) => { const t = ms(v); return t ? new Date(t).toLocaleString("en-GB", { timeZone: "Asia/Karachi", hour12: false }) : "-"; };
const PKT_MS = 5 * 3_600_000;
export const yesterdayKey = (now) => new Date(now + PKT_MS - 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");

// Measures the public health endpoint round trip every 30 s.
export function useApiHealth() {
  const [state, setState] = useState({ ok: null, latencyMs: null, checkedAt: null });
  useEffect(() => {
    let live = true;
    const check = async () => {
      const t0 = performance.now();
      try {
        const r = await fetch(`${API_BASE}/health`);
        if (live) setState({ ok: r.ok, latencyMs: Math.round(performance.now() - t0), checkedAt: Date.now() });
      } catch {
        if (live) setState({ ok: false, latencyMs: null, checkedAt: Date.now() });
      }
    };
    check();
    const t = setInterval(check, 30_000);
    return () => { live = false; clearInterval(t); };
  }, []);
  return state;
}

function Service({ icon: Icon, name, tone, status, detail }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-line bg-panel p-4">
      <Icon size={18} className="mt-0.5 text-accent" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2"><p className="text-sm font-medium">{name}</p><Badge tone={tone} dot>{status}</Badge></div>
        <p className="mt-1 text-xs text-ink-faint">{detail}</p>
      </div>
    </div>
  );
}

// System health and activity log (KAN-181, DM-04): service status, camera connectivity, data freshness, the daily
// job, Demo Mode, and every audited action with search.
export default function HealthPage() {
  const api = useApiHealth();
  const sim = useSimulation();
  const { intersections, states } = useTrafficData();
  const [cameras, setCameras] = useState(null);
  const [audit, setAudit] = useState(null);
  const [daily, setDaily] = useState(undefined);
  const [query, setQuery] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5_000); return () => clearInterval(t); }, []);
  useEffect(() => watch("Camera", {}, setCameras, () => setCameras([])), []);
  useEffect(() => watch("AuditLog", { sort: newest("at"), limit: 300 }, setAudit, () => setAudit([])), []);
  useEffect(() => { getOne("DailyAggregate", `INT-001_${yesterdayKey(Date.now())}`).then(setDaily, () => setDaily(null)); }, []);

  const live = Object.values(states).filter((s) => ms(s.updatedAt) && now - ms(s.updatedAt) < 90_000).length;
  const camList = cameras || [];
  const camOnline = camList.filter((c) => c.status === "ACTIVE").length;
  const realWorker = camList.filter((c) => c.scheme !== "demo").sort((a, b) => (ms(b.lastHeartbeat) || 0) - (ms(a.lastHeartbeat) || 0))[0];
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (audit || []).filter((a) => !q || [a.action, a.actorRole, a.target, a.actorUid].some((v) => v?.toLowerCase().includes(q)));
  }, [audit, query]);

  return (
    <div className="space-y-5">
      <PageHeader icon={HeartPulse} title="System health" subtitle="Services, devices, data freshness and the activity log" />
      <section aria-label="Services" className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Service icon={Server} name="API (AWS Lambda)" tone={api.ok == null ? "neutral" : api.ok ? "ok" : "crit"} status={api.ok == null ? "Checking" : api.ok ? "Healthy" : "Unreachable"}
          detail={api.latencyMs != null ? `Health check ${api.latencyMs} ms · every 30 s` : "Health check every 30 s"} />
        <Service icon={Database} name="Live data (AppSync + DynamoDB)" tone={!intersections.length ? "neutral" : live ? "ok" : "warn"}
          status={!intersections.length ? "Checking" : live ? "Receiving" : "No recent data"}
          detail={`${live} of ${intersections.length} junctions reported in the last 90 s`} />
        <Service icon={Cctv} name="Cameras" tone={cameras === null ? "neutral" : camOnline === camList.length && camList.length ? "ok" : camOnline ? "warn" : "crit"}
          status={cameras === null ? "Checking" : `${camOnline}/${camList.length} online`}
          detail={realWorker ? `Camera worker (${realWorker.id}) last heartbeat ${ago(realWorker.lastHeartbeat, now)}` : "No camera worker registered"} />
        <Service icon={Timer} name="Daily aggregates job" tone={daily ? "ok" : daily === null ? "warn" : "neutral"} status={daily ? "Ran" : daily === null ? "Not found" : "Checking"}
          detail={daily ? `Yesterday's summary built ${fmt(daily.builtAt)} PKT (EventBridge, 00:30 PKT)` : "Builds yesterday's summaries at 00:30 PKT"} />
        <Service icon={Activity} name="Demo Mode" tone={sim?.status === "RUNNING" ? "demo" : "neutral"} status={sim?.status ? sim.status.toLowerCase() : "stopped"}
          detail={sim?.status === "RUNNING" ? `Simulated traffic until ${fmt(sim.until)} PKT (${sim.profile})` : "No simulated traffic"} />
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Camera connectivity" subtitle="Status and last heartbeat per camera">
          <Table label="Cameras" head={["Camera", "Junction", "Status", "Last heartbeat"]} className="max-h-96 overflow-y-auto">
            {[...camList].sort((a, b) => a.id.localeCompare(b.id)).map((c) => (
              <tr key={c.id}><td className="px-3 py-2 font-mono text-xs">{c.id}</td><td className="px-3 py-2">{c.intersectionId}</td>
                <td className="px-3 py-2"><Badge tone={c.status === "ACTIVE" ? "ok" : c.status === "OFFLINE" ? "crit" : "warn"} dot>{(c.status || "unknown").toLowerCase()}</Badge>{c.scheme === "demo" && <Badge tone="demo" className="ml-1">demo</Badge>}</td>
                <td className="px-3 py-2 text-ink-muted">{ago(c.lastHeartbeat, now)}</td></tr>
            ))}
          </Table>
        </Card>
        <Card title="Data freshness" subtitle="Last state update per junction (stale after 90 s)">
          <Table label="Data freshness" head={["Junction", "Area", "Last update", "Source"]} className="max-h-96 overflow-y-auto">
            {[...intersections].sort((a, b) => a.id.localeCompare(b.id)).map((i) => {
              const s = states[i.id];
              const fresh = s && ms(s.updatedAt) && now - ms(s.updatedAt) < 90_000;
              return (
                <tr key={i.id}><td className="px-3 py-2">{i.name}</td><td className="px-3 py-2 text-ink-muted">{i.area}</td>
                  <td className="px-3 py-2"><Badge tone={fresh ? "ok" : "neutral"} dot>{s ? ago(s.updatedAt, now) : "never"}</Badge></td>
                  <td className="px-3 py-2 text-xs text-ink-faint">{s?.workerId || "-"}</td></tr>
              );
            })}
          </Table>
        </Card>
      </div>

      <Card title="Activity log" subtitle="Every audited action (user management, overrides, settings, alerts, Demo Mode)"
        actions={<label className="relative"><span className="sr-only">Search activity</span><Search size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-ink-faint" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search action, role, target" className={`${inputClass} h-8 w-56 pl-8`} /></label>}>
        {audit === null ? <p className="text-sm text-ink-muted">Loading...</p> : !rows.length ? <EmptyState title="No matching activity" /> : (
          <Table label="Activity log" head={["Time (PKT)", "Action", "By", "Target", "Details"]} className="max-h-[32rem] overflow-y-auto">
            {rows.slice(0, 200).map((a) => (
              <tr key={a.id}><td className="whitespace-nowrap px-3 py-2 text-ink-muted">{fmt(a.at)}</td><td className="px-3 py-2 font-mono text-xs">{a.action}</td>
                <td className="px-3 py-2"><Badge>{a.actorRole || "-"}</Badge></td><td className="px-3 py-2 text-xs">{a.target}</td>
                <td className="max-w-xs truncate px-3 py-2 text-xs text-ink-faint" title={JSON.stringify(a.details || {})}>{a.details ? JSON.stringify(a.details) : ""}</td></tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}

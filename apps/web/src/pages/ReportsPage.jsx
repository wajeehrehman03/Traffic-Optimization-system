import { useEffect, useRef, useState } from "react";
import { FileBarChart2 } from "lucide-react";
import { byId, watch } from "../data.js";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import HourlyChart from "../reports/HourlyChart.jsx";
import IntersectionOptions from "../reports/IntersectionOptions.jsx";
import AnomalyHistory from "../reports/AnomalyHistory.jsx";
import HeatMap from "../reports/HeatMap.jsx";
import ReportExport from "../reports/ReportExport.jsx";
import { PRESETS, download, rangeFor, svgToPng, usesDaily } from "../reports/exporters.js";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button, Card, Field, LoadingBlock, PageHeader, inputClass } from "../ui/index.jsx";

import { API_BASE as BASE } from "../data.js";
const CLASS_LABELS = { car: "Cars", motorcycle: "Motorcycles", bus: "Buses", truck: "Trucks", autoRickshaw: "Auto rickshaws" };

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const axis = { stroke: "#66758c", fontSize: 11, tickLine: false, axisLine: false };
const tip = { contentStyle: { background: "#111827", border: "1px solid #233047", borderRadius: 8, fontSize: 12 } };
const dateLabel = (k) => `${k.slice(6, 8)}/${k.slice(4, 6)}`;

// Analytics from daily summaries (ranges beyond 8 days): weekday pattern, peak hours, incidents, demo share.
export function dailyAnalytics(rows) {
  const weekday = WEEKDAYS.map((d) => ({ day: d, total: 0, n: 0 }));
  const peak = Array.from({ length: 24 }, (_, hour) => ({ hour, vehicles: 0 }));
  let anomalies = 0;
  let emergencies = 0;
  let demo = 0;
  let hours = 0;
  for (const r of rows) {
    const wd = new Date(Date.UTC(+r.date.slice(0, 4), +r.date.slice(4, 6) - 1, +r.date.slice(6, 8))).getUTCDay();
    weekday[wd].total += r.vehicles || 0;
    weekday[wd].n += 1;
    (r.hourly || []).forEach((v, h) => { peak[h].vehicles += v || 0; });
    anomalies += r.anomalies || 0;
    emergencies += r.emergencies || 0;
    demo += r.demoHours || 0;
    hours += r.hoursWithData || 0;
  }
  return { weekday: weekday.map((w) => ({ day: w.day, average: w.n ? Math.round(w.total / w.n) : 0 })), peak, anomalies, emergencies,
    demoShare: hours ? Math.round((demo / hours) * 100) : null };
}

function MiniBars({ data, x, y, colour, label }) {
  return (
    <div className="h-48" role="img" aria-label={label}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ left: -8 }}>
          <CartesianGrid stroke="#233047" vertical={false} />
          <XAxis dataKey={x} {...axis} />
          <YAxis {...axis} width={52} />
          <Tooltip {...tip} formatter={(v) => [v.toLocaleString(), y]} />
          <Bar dataKey={y} fill={colour} radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// HR-01 hourly report (ranges up to 8 days) and daily analytics for longer ranges (KAN-187): presets today /
// yesterday / 7 / 30 / 90 days / custom, totals, class mix, peak hours, weekday pattern, incident counts, exports.
export function ReportsView({ intersections, report, daily, loading, error, params, onParams, onExportPng, onExportCsv, chartRef }) {
  const rows = report?.rows || [];
  const source = daily?.rows || rows;
  const totals = source.reduce((t, r) => {
    for (const [k, v] of Object.entries(r.classCounts || {})) t[k] = (t[k] || 0) + v;
    return t;
  }, {});
  const vehicles = daily ? daily.rows.reduce((a, r) => a + (r.vehicles || 0), 0) : report?.totals?.vehicles;
  const peak = rows.reduce((p, r) => (r.vehicles > (p?.vehicles ?? -1) ? r : p), null);
  const a = daily ? dailyAnalytics(daily.rows) : null;
  const busiest = a ? a.peak.reduce((p, h) => (h.vehicles > p.vehicles ? h : p), { hour: null, vehicles: -1 }) : null;
  const empty = daily ? !daily.rows.length : report && !rows.length;
  const busiestText = daily
    ? (busiest?.hour != null ? `${String(busiest.hour).padStart(2, "0")}:00` : "-")
    : peak ? `${new Date(Date.parse(peak.hourStart) + 5 * 3_600_000).toISOString().slice(11, 13)}:00 (${peak.vehicles})` : "-";
  return (
    <section className="space-y-4">
      <Card title="Hourly traffic report" subtitle={daily ? "Daily summaries for ranges longer than 8 days" : "Vehicles per hour from the hourly aggregates"}>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Intersection">
            <select value={params.intersectionId} onChange={(e) => onParams({ intersectionId: e.target.value })} className={inputClass}>
              <IntersectionOptions intersections={intersections} />
            </select>
          </Field>
          <Field label="Range">
            <select value={params.preset} onChange={(e) => onParams({ preset: e.target.value })} className={inputClass}>
              {PRESETS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </Field>
          {params.preset === "custom" && (
            <>
              <Field label="From"><input type="date" value={params.from || ""} onChange={(e) => onParams({ from: e.target.value })} className={inputClass} /></Field>
              <Field label="To"><input type="date" value={params.to || ""} onChange={(e) => onParams({ to: e.target.value })} className={inputClass} /></Field>
            </>
          )}
          <div className="ml-auto flex gap-2">
            <Button onClick={onExportPng} disabled={!rows.length || !!daily}>Export PNG</Button>
            <Button onClick={onExportCsv} disabled={!rows.length || !!daily}>Export CSV</Button>
          </div>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-crit">Could not load the report ({error}).</p>}
        {loading && <div className="mt-3"><LoadingBlock rows={2} /></div>}
        {empty && <p className="mt-3 text-sm text-ink-muted">No traffic recorded for this range.</p>}
        {!daily && rows.length > 0 && (
          <div className="mt-4"><HourlyChart ref={chartRef} rows={rows} title={`${params.intersectionId}: vehicles per hour`} /></div>
        )}
        {daily && daily.rows.length > 0 && (
          <div className="mt-4 h-64" role="img" aria-label="Vehicles per day">
            <ResponsiveContainer>
              <BarChart data={daily.rows.map((r) => ({ ...r, label: dateLabel(r.date) }))} margin={{ left: -8, right: 8, top: 8 }}>
                <CartesianGrid stroke="#233047" vertical={false} />
                <XAxis dataKey="label" {...axis} interval="preserveStartEnd" minTickGap={24} />
                <YAxis {...axis} width={52} />
                <Tooltip {...tip} formatter={(v) => [v.toLocaleString(), "vehicles"]} />
                <Bar dataKey="vehicles" fill="#22b8e6" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
        {source.length > 0 && (
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4 lg:grid-cols-7" aria-label="Totals">
            <div><dt className="text-xs text-ink-faint">Vehicles</dt><dd className="tabular">{vehicles?.toLocaleString()}</dd></div>
            <div><dt className="text-xs text-ink-faint">Busiest hour</dt><dd className="tabular">{busiestText}</dd></div>
            {Object.entries(CLASS_LABELS).map(([k, label]) => (
              <div key={k}><dt className="text-xs text-ink-faint">{label}</dt><dd className="tabular">{(totals[k] ?? 0).toLocaleString()}</dd></div>
            ))}
          </dl>
        )}
      </Card>
      {a && daily.rows.length > 0 && (
        <div className="grid gap-4 xl:grid-cols-3">
          <Card title="Weekday pattern" subtitle="Average vehicles per day"><MiniBars data={a.weekday} x="day" y="average" colour="#a78bfa" label="Average vehicles by weekday" /></Card>
          <Card title="Peak traffic hours" subtitle="Vehicles by hour of day (PKT) over the range"><MiniBars data={a.peak} x="hour" y="vehicles" colour="#22b8e6" label="Vehicles by hour of day" /></Card>
          <Card title="Incidents and emergencies" subtitle="Counted in the daily summaries">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg border border-line p-3"><dt className="text-xs text-ink-faint">Anomaly alerts</dt><dd className="text-xl font-semibold tabular">{a.anomalies}</dd></div>
              <div className="rounded-lg border border-line p-3"><dt className="text-xs text-ink-faint">Emergency events</dt><dd className="text-xl font-semibold tabular">{a.emergencies}</dd></div>
            </dl>
            {a.demoShare != null && <p className="mt-3 text-xs text-ink-faint">{a.demoShare}% of the hours in this range come from simulated demo data.</p>}
          </Card>
        </div>
      )}
    </section>
  );
}

export default function ReportsPage() {
  const { getToken, profile } = useAuth();
  const chartRef = useRef(null);
  const [intersections, setIntersections] = useState([]);
  const [params, setParams] = useState({ intersectionId: "", preset: "7d" });
  const [state, setState] = useState({ report: null, daily: null, loading: false, error: null });

  useEffect(() => watch("Intersection", { sort: byId }, (list) => {
    setIntersections(list);
    setParams((p) => (p.intersectionId ? p : { ...p, intersectionId: list[0]?.id || "" }));
  }), []);

  const range = () => rangeFor(params.preset, Date.now(), { from: params.from, to: params.to });
  const query = () => {
    const { from, to } = range();
    return `intersectionId=${params.intersectionId}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  };

  useEffect(() => {
    if (!params.intersectionId) return;
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    (async () => {
      try {
        const daily = usesDaily(range());
        const data = await apiFetch(`/reports/${daily ? "daily" : "hourly"}?${query()}`, { token: await getToken() });
        if (!cancelled) setState({ report: daily ? null : data, daily: daily ? data : null, loading: false, error: null });
      } catch (err) {
        if (!cancelled) setState({ report: null, daily: null, loading: false, error: err.code || "failed" });
      }
    })();
    return () => { cancelled = true; };
  }, [params.intersectionId, params.preset, params.from, params.to]);   // eslint-disable-line react-hooks/exhaustive-deps

  const exportPng = async () => download(await svgToPng(chartRef.current), `hourly_${params.intersectionId}_${params.preset}.png`);
  const exportCsv = async () => {
    const res = await fetch(`${BASE}/reports/hourly.csv?${query()}`, { headers: { Authorization: `Bearer ${await getToken()}` } });
    download(await res.blob(), `hourly_${params.intersectionId}_${params.preset}.csv`);
  };

  return (
    <div className="space-y-5">
      <PageHeader icon={FileBarChart2} title="Reports and analytics" subtitle="Traffic history, peak hours, incidents and exports per intersection" />
      <ReportsView intersections={intersections} {...state} params={params} chartRef={chartRef}
        onParams={(p) => setParams((cur) => ({ ...cur, ...p }))} onExportPng={exportPng} onExportCsv={exportCsv} />
      <HeatMap intersections={intersections} />
      {["ADMIN", "REPORTER"].includes(profile?.role) && <ReportExport intersections={intersections} />}
      <AnomalyHistory intersections={intersections} />
    </div>
  );
}

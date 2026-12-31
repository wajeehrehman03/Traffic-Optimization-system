import { useEffect, useRef, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase.js";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import HourlyChart from "../reports/HourlyChart.jsx";
import IntersectionOptions from "../reports/IntersectionOptions.jsx";
import AnomalyHistory from "../reports/AnomalyHistory.jsx";
import HeatMap from "../reports/HeatMap.jsx";
import ReportExport from "../reports/ReportExport.jsx";
import { download, rangeFor, svgToPng } from "../reports/exporters.js";

const BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";
const CLASS_LABELS = { car: "Cars", motorcycle: "Motorcycles", bus: "Buses", truck: "Trucks", autoRickshaw: "Auto rickshaws" };

// HR-01 hourly report: choose intersection and range, view the chart, export PNG or CSV. HR-02 heat map, HR-03 export (ADMIN, REPORTER) and AD-03 history below.
export function ReportsView({ intersections, report, loading, error, params, onParams, onExportPng, onExportCsv, chartRef }) {
  const totals = report?.rows?.reduce((t, r) => {
    for (const [k, v] of Object.entries(r.classCounts)) t[k] = (t[k] || 0) + v;
    return t;
  }, {}) || {};
  const peak = report?.rows?.reduce((p, r) => (r.vehicles > (p?.vehicles ?? -1) ? r : p), null);
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 bg-slate-900 border border-slate-800 rounded-lg p-4">
        <h2 className="font-semibold mr-auto">Hourly traffic report</h2>
        <label className="text-xs text-slate-400">Intersection
          <select value={params.intersectionId} onChange={(e) => onParams({ intersectionId: e.target.value })}
            className="ml-2 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-sm text-slate-100">
            <IntersectionOptions intersections={intersections} />
          </select>
        </label>
        <label className="text-xs text-slate-400">Range
          <select value={params.preset} onChange={(e) => onParams({ preset: e.target.value })}
            className="ml-2 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-sm text-slate-100">
            <option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option>
          </select>
        </label>
        <button onClick={onExportPng} disabled={!report?.rows?.length} className="rounded-md border border-slate-700 px-3 py-1 text-sm disabled:opacity-40">Export PNG</button>
        <button onClick={onExportCsv} disabled={!report?.rows?.length} className="rounded-md border border-slate-700 px-3 py-1 text-sm disabled:opacity-40">Export CSV</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-400">Could not load the report ({error}).</p>}
      {loading && <p className="text-sm text-slate-400">Loading...</p>}
      {report && !report.rows.length && <p className="text-sm text-slate-500">No traffic recorded for this range.</p>}
      {report?.rows?.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3">
          <HourlyChart ref={chartRef} rows={report.rows} title={`${params.intersectionId}: vehicles per hour`} />
          <dl className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-sm" aria-label="Totals">
            <div><dt className="text-slate-500 text-xs">Vehicles</dt><dd>{report.totals.vehicles}</dd></div>
            <div><dt className="text-slate-500 text-xs">Busiest hour</dt><dd>{peak ? `${new Date(Date.parse(peak.hourStart) + 5 * 3_600_000).toISOString().slice(11, 13)}:00 (${peak.vehicles})` : "-"}</dd></div>
            {Object.entries(CLASS_LABELS).map(([k, label]) => (
              <div key={k}><dt className="text-slate-500 text-xs">{label}</dt><dd>{totals[k] ?? 0}</dd></div>
            ))}
          </dl>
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
  const [state, setState] = useState({ report: null, loading: false, error: null });

  useEffect(() => onSnapshot(collection(db, "intersections"), (s) => {
    const list = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.id.localeCompare(b.id));
    setIntersections(list);
    setParams((p) => (p.intersectionId ? p : { ...p, intersectionId: list[0]?.id || "" }));
  }), []);

  const query = () => {
    const { from, to } = rangeFor(params.preset);
    return `intersectionId=${params.intersectionId}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  };

  useEffect(() => {
    if (!params.intersectionId) return;
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    (async () => {
      try {
        const report = await apiFetch(`/reports/hourly?${query()}`, { token: await getToken() });
        if (!cancelled) setState({ report, loading: false, error: null });
      } catch (err) {
        if (!cancelled) setState({ report: null, loading: false, error: err.code || "failed" });
      }
    })();
    return () => { cancelled = true; };
  }, [params.intersectionId, params.preset]);   // eslint-disable-line react-hooks/exhaustive-deps

  const exportPng = async () => download(await svgToPng(chartRef.current), `hourly_${params.intersectionId}_${params.preset}.png`);
  const exportCsv = async () => {
    const res = await fetch(`${BASE}/reports/hourly.csv?${query()}`, { headers: { Authorization: `Bearer ${await getToken()}` } });
    download(await res.blob(), `hourly_${params.intersectionId}_${params.preset}.csv`);
  };

  return (
    <div className="space-y-6">
      <ReportsView intersections={intersections} {...state} params={params} chartRef={chartRef}
        onParams={(p) => setParams((cur) => ({ ...cur, ...p }))} onExportPng={exportPng} onExportCsv={exportCsv} />
      <HeatMap intersections={intersections} />
      {["ADMIN", "REPORTER"].includes(profile?.role) && <ReportExport intersections={intersections} />}
      <AnomalyHistory intersections={intersections} />
    </div>
  );
}

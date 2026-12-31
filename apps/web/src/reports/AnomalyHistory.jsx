import { useState } from "react";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { download } from "./exporters.js";
import IntersectionOptions from "./IntersectionOptions.jsx";

const BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";
const PKT_MS = 5 * 3_600_000;
const DAY_MS = 86_400_000;
const TYPES = { CONGESTION: "Congestion", BREAKDOWN: "Breakdown", ACCIDENT: "Suspected accident", DATA_QUALITY: "Camera / data problem" };
const fmt = (iso) => (iso ? new Date(Date.parse(iso) + PKT_MS).toISOString().replace("T", " ").slice(0, 16) : "-");

// Calendar days in Pakistan time (UTC+5) -> UTC range [from 00:00, day after `to` 00:00).
export function dayRange(fromDay, toDay) {
  return { from: new Date(Date.parse(`${fromDay}T00:00:00Z`) - PKT_MS).toISOString(),
    to: new Date(Date.parse(`${toDay}T00:00:00Z`) - PKT_MS + DAY_MS).toISOString() };
}

export function defaultDays(now = Date.now()) {
  const today = new Date(now + PKT_MS).toISOString().slice(0, 10);
  return { fromDay: new Date(Date.parse(today) - 6 * DAY_MS).toISOString().slice(0, 10), toDay: today };
}

export function historyQuery({ intersectionId, type, fromDay, toDay }) {
  const { from, to } = dayRange(fromDay, toDay);
  const p = new URLSearchParams({ from, to });
  if (intersectionId) p.set("intersectionId", intersectionId);
  if (type) p.set("type", type);
  return p.toString();
}

// AD-03 (PID6): search past anomaly alerts by date range, intersection and type; load more; export CSV.
export function AnomalyHistoryView({ intersections, filters, onFilters, onSearch, onMore, onExport, result, loading, error }) {
  const select = "ml-2 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-sm text-slate-100";
  return (
    <section className="space-y-3 bg-slate-900 border border-slate-800 rounded-lg p-4">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); onSearch(); }}>
        <h2 className="font-semibold mr-auto">Anomaly history</h2>
        <label className="text-xs text-slate-400">Intersection
          <select value={filters.intersectionId} onChange={(e) => onFilters({ intersectionId: e.target.value })} className={select}>
            <option value="">All</option>
            <IntersectionOptions intersections={intersections} />
          </select>
        </label>
        <label className="text-xs text-slate-400">Type
          <select value={filters.type} onChange={(e) => onFilters({ type: e.target.value })} className={select}>
            <option value="">All</option>
            {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="text-xs text-slate-400">From
          <input type="date" value={filters.fromDay} max={filters.toDay} onChange={(e) => onFilters({ fromDay: e.target.value })} className={select} />
        </label>
        <label className="text-xs text-slate-400">To
          <input type="date" value={filters.toDay} min={filters.fromDay} onChange={(e) => onFilters({ toDay: e.target.value })} className={select} />
        </label>
        <button type="submit" disabled={loading} className="rounded-md bg-sky-700 px-3 py-1 text-sm disabled:opacity-40">Search</button>
        <button type="button" onClick={onExport} disabled={!result?.rows.length} className="rounded-md border border-slate-700 px-3 py-1 text-sm disabled:opacity-40">Export CSV</button>
      </form>
      {error && <p role="alert" className="text-sm text-red-400">Could not load the history ({error === "range_too_long" ? "choose at most 31 days" : error}).</p>}
      {result && !result.rows.length && <p className="text-sm text-slate-500">No anomalies in this range.</p>}
      {result?.rows.length > 0 && (
        <>
          <table className="w-full text-sm" aria-label="Anomaly history">
            <thead className="text-left text-xs text-slate-500">
              <tr><th className="py-1">Detected (PKT)</th><th>Intersection</th><th>Type</th><th>Severity</th><th>Status</th><th>Resolved</th></tr>
            </thead>
            <tbody>
              {result.rows.map((a) => (
                <tr key={a.id} className="border-t border-slate-800">
                  <td className="py-1.5">{fmt(a.detectedAt)}</td>
                  <td>{a.intersectionName || a.intersectionId}{a.laneId ? ` (${a.laneId})` : ""}</td>
                  <td>{TYPES[a.type] || a.type}<span className="block text-xs text-slate-500">{a.rule}</span></td>
                  <td>{a.severity}</td>
                  <td>{a.status}</td>
                  <td>{fmt(a.resolvedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span>{result.rows.length} shown</span>
            {result.nextCursor && <button onClick={onMore} disabled={loading} className="rounded border border-slate-700 px-2 py-0.5 text-slate-200">Load more</button>}
          </div>
        </>
      )}
    </section>
  );
}

export default function AnomalyHistory({ intersections }) {
  const { getToken } = useAuth();
  const [filters, setFilters] = useState({ intersectionId: "", type: "", ...defaultDays() });
  const [state, setState] = useState({ result: null, loading: false, error: null, query: null });

  const load = async (query, cursor) => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const page = await apiFetch(`/anomalies?${query}${cursor ? `&cursor=${cursor}` : ""}`, { token: await getToken() });
      setState((s) => ({ query, loading: false, error: null,
        result: { rows: [...(cursor ? s.result.rows : []), ...page.rows], nextCursor: page.nextCursor } }));
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: err.code || "failed" }));
    }
  };

  const exportCsv = async () => {
    const res = await fetch(`${BASE}/anomalies/export.csv?${state.query}`, { headers: { Authorization: `Bearer ${await getToken()}` } });
    download(await res.blob(), `anomalies_${filters.intersectionId || "all"}_${filters.fromDay}_${filters.toDay}.csv`);
  };

  return <AnomalyHistoryView intersections={intersections} filters={filters} {...state}
    onFilters={(f) => setFilters((cur) => ({ ...cur, ...f }))} onSearch={() => load(historyQuery(filters))}
    onMore={() => load(state.query, state.result.nextCursor)} onExport={exportCsv} />;
}

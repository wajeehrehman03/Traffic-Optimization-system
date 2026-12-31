import { useEffect, useState } from "react";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { rangeFor } from "./exporters.js";
import IntersectionOptions from "./IntersectionOptions.jsx";

// Sequential blue ramp (dataviz reference palette, steps 700 -> 100). On the dark dashboard "near zero" recedes
// into the surface, so low values are the darkest step and the busiest hours the lightest.
export const RAMP = ["#0d366b", "#104281", "#184f95", "#1c5cab", "#256abf", "#2a78d6", "#3987e5", "#5598e7", "#86b6ef", "#cde2fb"];
const ROWS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]];
const hh = (h) => `${String(h).padStart(2, "0")}:00`;

export function binColour(mean, max) {
  if (mean === null || mean === undefined) return null;
  if (!max) return RAMP[0];
  return RAMP[Math.min(RAMP.length - 1, Math.floor((mean / max) * RAMP.length))];
}

// HR-02 (PID6): peak-hour heat map - mean vehicles per hour for each weekday (rows) and local hour (columns).
export function HeatMapView({ intersections, params, onParams, data, loading, error }) {
  const [hover, setHover] = useState(null);
  const select = "ml-2 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-sm text-slate-100";
  const peak = data?.cells && ROWS.flatMap(([d, day]) => data.cells[d].map((c, h) => ({ ...c, day, h })))
    .reduce((p, c) => ((c.mean ?? -1) > (p?.mean ?? -1) ? c : p), null);
  return (
    <section className="space-y-3 bg-slate-900 border border-slate-800 rounded-lg p-4">
      <div className="flex flex-wrap items-end gap-3">
        <h2 className="font-semibold mr-auto">Peak-hour heat map</h2>
        <label className="text-xs text-slate-400">Intersection
          <select value={params.intersectionId} onChange={(e) => onParams({ intersectionId: e.target.value })} className={select}>
            <IntersectionOptions intersections={intersections} />
          </select>
        </label>
        <label className="text-xs text-slate-400">Range
          <select value={params.preset} onChange={(e) => onParams({ preset: e.target.value })} className={select}>
            <option value="7d">Last 7 days</option><option value="28d">Last 4 weeks</option><option value="30d">Last 30 days</option>
          </select>
        </label>
      </div>
      {error && <p role="alert" className="text-sm text-red-400">Could not load the heat map ({error}).</p>}
      {loading && <p className="text-sm text-slate-400">Loading...</p>}
      {data && !data.hours && <p className="text-sm text-slate-500">No traffic recorded for this range.</p>}
      {data?.hours > 0 && (
        <>
          <p className="text-sm text-slate-300 min-h-5" aria-live="polite">
            {hover
              ? <><strong className="text-slate-100">{hover.mean === null ? "No data" : `${hover.mean} vehicles/hour`}</strong>
                <span className="text-slate-400"> {hover.day} {hh(hover.h)}{hover.n ? ` (mean of ${hover.n} h)` : ""}</span></>
              : peak && <span className="text-slate-400">Busiest: <strong className="text-slate-100">{peak.day} {hh(peak.h)}</strong>, {peak.mean} vehicles/hour</span>}
          </p>
          <div className="overflow-x-auto">
            <div role="grid" aria-label="Mean vehicles per hour by weekday and hour" className="inline-grid gap-[2px] text-[10px] text-slate-400"
              style={{ gridTemplateColumns: "2.5rem repeat(24, minmax(1.25rem, 1fr))" }} onMouseLeave={() => setHover(null)}>
              <span />
              {Array.from({ length: 24 }, (_, h) => <span key={h} className="text-center">{h % 3 === 0 ? String(h).padStart(2, "0") : ""}</span>)}
              {ROWS.map(([d, day]) => (
                <div role="row" key={day} className="contents">
                  <span role="rowheader" className="pr-1 leading-5">{day}</span>
                  {data.cells[d].map((c, h) => {
                    const colour = binColour(c.mean, data.max);
                    return (
                      <span key={h} role="gridcell" tabIndex={0} data-mean={c.mean ?? ""}
                        aria-label={`${day} ${hh(h)}: ${c.mean === null ? "no data" : `${c.mean} vehicles per hour`}`}
                        onMouseEnter={() => setHover({ ...c, day, h })} onFocus={() => setHover({ ...c, day, h })}
                        className={`h-5 rounded-[2px] outline-offset-1 hover:outline hover:outline-2 hover:outline-slate-100 focus:outline focus:outline-2 focus:outline-slate-100 ${colour ? "" : "border border-dashed border-slate-700"}`}
                        style={colour ? { background: colour } : undefined} />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-400" aria-label="Legend">
            <span>0</span>
            <span className="flex gap-[2px]">{RAMP.map((c) => <span key={c} className="h-3 w-4 rounded-[2px]" style={{ background: c }} />)}</span>
            <span>{Math.round(data.max)} vehicles/hour</span>
            <span className="ml-3 h-3 w-4 rounded-[2px] border border-dashed border-slate-700" /><span>no data</span>
          </div>
          <details className="text-xs text-slate-400">
            <summary className="cursor-pointer">Table view</summary>
            <table className="mt-2 text-right" aria-label="Heat map table">
              <thead><tr><th className="text-left pr-2">Day</th>{Array.from({ length: 24 }, (_, h) => <th key={h} className="px-1">{String(h).padStart(2, "0")}</th>)}</tr></thead>
              <tbody>{ROWS.map(([d, day]) => <tr key={day}><th className="text-left pr-2">{day}</th>{data.cells[d].map((c, h) => <td key={h} className="px-1 text-slate-300">{c.mean ?? "-"}</td>)}</tr>)}</tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}

export default function HeatMap({ intersections }) {
  const { getToken } = useAuth();
  const [params, setParams] = useState({ intersectionId: "", preset: "28d" });
  const [state, setState] = useState({ data: null, loading: false, error: null });
  const intersectionId = params.intersectionId || intersections[0]?.id || "";

  useEffect(() => {
    if (!intersectionId) return undefined;
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    (async () => {
      try {
        const { from, to } = rangeFor(params.preset);
        const data = await apiFetch(`/reports/heatmap?intersectionId=${intersectionId}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
          { token: await getToken() });
        if (!cancelled) setState({ data, loading: false, error: null });
      } catch (err) {
        if (!cancelled) setState({ data: null, loading: false, error: err.code || "failed" });
      }
    })();
    return () => { cancelled = true; };
  }, [intersectionId, params.preset]);   // eslint-disable-line react-hooks/exhaustive-deps

  return <HeatMapView intersections={intersections} params={{ ...params, intersectionId }} {...state}
    onParams={(p) => setParams((cur) => ({ ...cur, ...p }))} />;
}

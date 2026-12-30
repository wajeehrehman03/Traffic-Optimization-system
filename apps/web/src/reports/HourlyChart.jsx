import { forwardRef } from "react";

export const CHART = { width: 900, height: 280, pad: { left: 48, right: 12, top: 16, bottom: 40 } };

// Hour label in Pakistan time (UTC+5) for an ISO hour start.
export function pkHour(iso) {
  const d = new Date(Date.parse(iso) + 5 * 3_600_000);
  return { day: `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`, hour: d.getUTCHours() };
}

// Bar heights and positions for the rows (pure, so it can be tested without a browser).
export function layoutBars(rows, { width, height, pad } = CHART) {
  const max = Math.max(1, ...rows.map((r) => r.vehicles));
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const bw = rows.length ? plotW / rows.length : 0;
  return {
    max,
    bars: rows.map((r, i) => {
      const h = (r.vehicles / max) * plotH;
      return { x: pad.left + i * bw, y: pad.top + plotH - h, w: Math.max(1, bw - 1), h, row: r };
    }),
  };
}

// HR-01 hourly chart: vehicles per hour (bars) with density-coloured bars and day markers. SVG, so it exports to PNG.
const HourlyChart = forwardRef(function HourlyChart({ rows, title }, ref) {
  const { width, height, pad } = CHART;
  const { max, bars } = layoutBars(rows);
  const colour = (d) => (d > 0.7 ? "#ef4444" : d >= 0.4 ? "#f59e0b" : "#22c55e");
  const ticks = [0, 0.5, 1].map((f) => Math.round(max * f));
  return (
    <svg ref={ref} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title} className="w-full h-auto bg-slate-950 rounded"
      xmlns="http://www.w3.org/2000/svg" fontFamily="sans-serif">
      <rect width={width} height={height} fill="#020617" />
      <text x={pad.left} y={12} fill="#cbd5e1" fontSize="12">{title}</text>
      {ticks.map((t) => {
        const y = pad.top + (height - pad.top - pad.bottom) * (1 - t / max);
        return (
          <g key={t}>
            <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="#1e293b" />
            <text x={pad.left - 6} y={y + 4} fill="#64748b" fontSize="10" textAnchor="end">{t}</text>
          </g>
        );
      })}
      {bars.map((b) => {
        const { day, hour } = pkHour(b.row.hourStart);
        return (
          <g key={b.row.hourStart}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={colour(b.row.meanDensity)} data-testid="bar">
              <title>{`${day} ${String(hour).padStart(2, "0")}:00 - ${b.row.vehicles} vehicles, density ${Math.round(b.row.meanDensity * 100)}%`}</title>
            </rect>
            {hour === 0 && <text x={b.x} y={height - pad.bottom + 14} fill="#94a3b8" fontSize="10">{day}</text>}
          </g>
        );
      })}
      <text x={pad.left} y={height - 8} fill="#64748b" fontSize="10">Vehicles per hour (Pakistan time) · bar colour = mean density</text>
    </svg>
  );
});

export default HourlyChart;

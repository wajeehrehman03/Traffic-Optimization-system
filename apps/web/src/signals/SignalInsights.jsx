import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { watchLatest } from "../data.js";
import { Card, EmptyState } from "../ui/index.jsx";
import evaluation from "./controllerEvaluation.json";

const SOURCE_FILL = { ADAPTIVE: "#22b8e6", MANUAL: "#eab308", EMERGENCY: "#3b82f6", FIXED_FALLBACK: "#9aa8bd" };
const axis = { stroke: "#66758c", fontSize: 11, tickLine: false, axisLine: false };

// Optimisation history (KAN-182): green time the controller gave each of the last 20 phases, coloured by who decided.
export function SignalHistory({ intersectionId }) {
  const [events, setEvents] = useState(null);
  useEffect(() => watchLatest("SignalEvent", "signalEventsByIntersection", { intersectionId }, { limit: 20 },
    (rows) => setEvents(rows.filter((e) => (e.type || "PHASE_CHANGE") === "PHASE_CHANGE")), () => setEvents([])), [intersectionId]);
  const data = [...(events || [])].reverse().map((e) => ({ id: e.id, phase: e.newPhase, greenSec: e.greenSec, source: e.source,
    label: new Date(e.ts?.toMillis?.() ?? e.ts).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour12: false }), reason: e.reason }));
  return (
    <Card title="Optimisation history" subtitle="Green time of the last 20 phases (blue adaptive, yellow manual, dark blue emergency)">
      {!data.length ? <EmptyState title="No signal changes yet" /> : (
        <div className="h-52" role="img" aria-label="Green time of recent phases">
          <ResponsiveContainer>
            <BarChart data={data} margin={{ left: -16, right: 8, top: 8 }}>
              <CartesianGrid stroke="#233047" vertical={false} />
              <XAxis dataKey="label" {...axis} interval={3} />
              <YAxis {...axis} unit="s" />
              <Tooltip contentStyle={{ background: "#111827", border: "1px solid #233047", borderRadius: 8, fontSize: 12 }}
                formatter={(v, _n, p) => [`${v} s ${p.payload.phase} (${p.payload.source.toLowerCase()})`, p.payload.reason]} />
              <Bar dataKey="greenSec" radius={[3, 3, 0, 0]}>{data.map((d) => <Cell key={d.id} fill={SOURCE_FILL[d.source] || "#9aa8bd"} />)}</Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

// Before/after: the measured SUMO comparison of the existing fixed plan, Webster and the adaptive controller.
export function ControllerComparison() {
  return (
    <Card title="Controller comparison (measured in SUMO)" subtitle="Mean wait per vehicle - existing 90 s plan vs Webster vs adaptive (Algorithm 6)">
      <div className="space-y-3">
        {evaluation.rows.map((r) => {
          const max = r.fixed.wait;
          return (
            <div key={r.demand}>
              <p className="mb-1 text-xs text-ink-muted">Demand {r.demand} · adaptive {Math.round((1 - r.adaptive.wait / r.fixed.wait) * 100)}% less wait than the existing plan</p>
              {[["Existing fixed 90 s", r.fixed.wait, "#ef4444"], ["Webster fixed", r.webster.wait, "#eab308"], ["Adaptive", r.adaptive.wait, "#22c55e"]].map(([label, v, c]) => (
                <div key={label} className="mb-1 flex items-center gap-2 text-xs">
                  <span className="w-32 text-ink-faint">{label}</span>
                  <div className="h-2 flex-1 rounded-full bg-raised"><div className="h-2 rounded-full" style={{ width: `${(v / max) * 100}%`, background: c }} /></div>
                  <span className="w-12 text-right tabular">{v} s</span>
                </div>
              ))}
            </div>
          );
        })}
        <p className="text-xs text-ink-faint">{evaluation.source}</p>
      </div>
    </Card>
  );
}

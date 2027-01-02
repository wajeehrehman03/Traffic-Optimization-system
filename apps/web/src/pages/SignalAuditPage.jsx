import { useEffect, useState } from "react";
import { TrafficCone as TrafficConeIcon } from "lucide-react";
import { PageHeader } from "../ui/index.jsx";
import { byId, watch, watchLatest } from "../data.js";

export const SOURCES = ["ADAPTIVE", "MANUAL", "EMERGENCY", "FIXED_FALLBACK"];
const SOURCE_STYLE = { ADAPTIVE: "text-accent", MANUAL: "text-warn", EMERGENCY: "text-crit", FIXED_FALLBACK: "text-ink-muted" };
const PAGE = 50;

const fmt = (ts) => {
  const ms = ts?.toMillis?.() ?? ts;
  return ms ? new Date(ms).toLocaleString("en-GB", { timeZone: "Asia/Karachi", hour12: false }) : "-";
};

// Latest signal changes of one intersection, optionally filtered by source (index intersectionId + ts), refreshed
// live whenever a new change is recorded.
export function useSignalEvents(intersectionId, source) {
  const [state, setState] = useState({ events: [], error: null });
  useEffect(() => {
    if (!intersectionId) return undefined;
    return watchLatest("SignalEvent", "signalEventsByIntersection", { intersectionId }, { limit: PAGE, filter: source ? { source: { eq: source } } : undefined },
      (events) => setState({ events, error: null }), (code) => setState({ events: [], error: code }));
  }, [intersectionId, source]);
  return state;
}

// SC-04: audit view of every signal change with time, phases, source and reason.
export function SignalAuditView({ intersections, intersectionId, source, events, error, onIntersection, onSource }) {
  return (
    <section className="bg-panel border border-line rounded-lg p-4 space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <h2 className="font-semibold mr-auto">Signal audit log</h2>
        <label className="text-xs text-ink-muted">Intersection
          <select value={intersectionId} onChange={(e) => onIntersection(e.target.value)} className="ml-2 rounded bg-raised border border-line px-2 py-1 text-sm text-ink">
            {intersections.map((i) => <option key={i.id} value={i.id}>{i.id} - {i.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-ink-muted">Source
          <select value={source} onChange={(e) => onSource(e.target.value)} className="ml-2 rounded bg-raised border border-line px-2 py-1 text-sm text-ink">
            <option value="">All</option>
            {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      </div>
      {error && <p role="alert" className="text-sm text-crit">Could not load the audit log ({error}).</p>}
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-ink-faint">
          <tr><th className="py-1">Time (PKT)</th><th>Change</th><th>Green</th><th>Source</th><th>Reason</th><th>By</th></tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id} className="border-t border-line">
              <td className="py-1.5 whitespace-nowrap">{fmt(e.ts)}</td>
              <td>{e.oldPhase} &rarr; {e.newPhase}</td>
              <td>{e.greenSec != null ? `${e.greenSec} s` : "-"}</td>
              <td className={SOURCE_STYLE[e.source] || ""}>{e.source}</td>
              <td className="text-ink-muted">{e.reason}</td>
              <td className="text-ink-faint">{e.actorUid || "system"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!events.length && !error && <p className="text-sm text-ink-faint">No signal changes recorded for this selection.</p>}
      <p className="text-xs text-ink-faint">Showing the latest {PAGE} changes. Records are kept for one year.</p>
    </section>
  );
}

export default function SignalAuditPage() {
  const [intersections, setIntersections] = useState([]);
  const [intersectionId, setIntersectionId] = useState("");
  const [source, setSource] = useState("");
  useEffect(() => watch("Intersection", { sort: byId }, (list) => {
    setIntersections(list);
    setIntersectionId((cur) => cur || list[0]?.id || "");
  }), []);
  const { events, error } = useSignalEvents(intersectionId, source);
  return (
    <div className="space-y-5">
      <PageHeader icon={TrafficConeIcon} title="Signal log" subtitle="Every signal change with time, phases, decision source and reason (SC-04)" />
      <SignalAuditView intersections={intersections} intersectionId={intersectionId} source={source} events={events}
    error={error} onIntersection={setIntersectionId} onSource={setSource} />
    </div>
  );
}

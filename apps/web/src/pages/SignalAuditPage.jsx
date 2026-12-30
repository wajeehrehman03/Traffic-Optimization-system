import { useEffect, useState } from "react";
import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "../firebase.js";

export const SOURCES = ["ADAPTIVE", "MANUAL", "EMERGENCY", "FIXED_FALLBACK"];
const SOURCE_STYLE = { ADAPTIVE: "text-sky-300", MANUAL: "text-amber-300", EMERGENCY: "text-red-400", FIXED_FALLBACK: "text-slate-300" };
const PAGE = 50;

const fmt = (ts) => {
  const ms = ts?.toMillis?.() ?? ts;
  return ms ? new Date(ms).toLocaleString("en-GB", { timeZone: "Asia/Karachi", hour12: false }) : "-";
};

// Latest signal changes of one intersection, optionally filtered by source (uses the composite indexes).
export function useSignalEvents(intersectionId, source) {
  const [state, setState] = useState({ events: [], error: null });
  useEffect(() => {
    if (!intersectionId) return undefined;
    const filters = [where("intersectionId", "==", intersectionId)];
    if (source) filters.push(where("source", "==", source));
    const q = query(collection(db, "signalEvents"), ...filters, orderBy("ts", "desc"), limit(PAGE));
    return onSnapshot(q, (s) => setState({ events: s.docs.map((d) => ({ id: d.id, ...d.data() })), error: null }),
      (err) => setState({ events: [], error: err.code || "unknown" }));
  }, [intersectionId, source]);
  return state;
}

// SC-04: audit view of every signal change with time, phases, source and reason.
export function SignalAuditView({ intersections, intersectionId, source, events, error, onIntersection, onSource }) {
  return (
    <section className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <h2 className="font-semibold mr-auto">Signal audit log</h2>
        <label className="text-xs text-slate-400">Intersection
          <select value={intersectionId} onChange={(e) => onIntersection(e.target.value)} className="ml-2 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-sm text-slate-100">
            {intersections.map((i) => <option key={i.id} value={i.id}>{i.id} - {i.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-slate-400">Source
          <select value={source} onChange={(e) => onSource(e.target.value)} className="ml-2 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-sm text-slate-100">
            <option value="">All</option>
            {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      </div>
      {error && <p role="alert" className="text-sm text-red-400">Could not load the audit log ({error}).</p>}
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr><th className="py-1">Time (PKT)</th><th>Change</th><th>Green</th><th>Source</th><th>Reason</th><th>By</th></tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id} className="border-t border-slate-800">
              <td className="py-1.5 whitespace-nowrap">{fmt(e.ts)}</td>
              <td>{e.oldPhase} &rarr; {e.newPhase}</td>
              <td>{e.greenSec != null ? `${e.greenSec} s` : "-"}</td>
              <td className={SOURCE_STYLE[e.source] || ""}>{e.source}</td>
              <td className="text-slate-400">{e.reason}</td>
              <td className="text-slate-500">{e.actorUid || "system"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!events.length && !error && <p className="text-sm text-slate-500">No signal changes recorded for this selection.</p>}
      <p className="text-xs text-slate-500">Showing the latest {PAGE} changes. Records are kept for one year.</p>
    </section>
  );
}

export default function SignalAuditPage() {
  const [intersections, setIntersections] = useState([]);
  const [intersectionId, setIntersectionId] = useState("");
  const [source, setSource] = useState("");
  useEffect(() => onSnapshot(collection(db, "intersections"), (s) => {
    const list = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.id.localeCompare(b.id));
    setIntersections(list);
    setIntersectionId((cur) => cur || list[0]?.id || "");
  }), []);
  const { events, error } = useSignalEvents(intersectionId, source);
  return <SignalAuditView intersections={intersections} intersectionId={intersectionId} source={source} events={events}
    error={error} onIntersection={setIntersectionId} onSource={setSource} />;
}

import { useEffect, useState } from "react";
import { newest, watch } from "../data.js";
import DemoBadge from "../DemoBadge.jsx";
import { Badge, Table } from "../ui/index.jsx";
import { OPEN_STATUSES } from "./useEmergencies.js";
import { useIntersections } from "./EmergencyAlerts.jsx";

const LABELS = { ambulance: "Ambulance", "fire engine": "Fire engine", "police vehicle": "Police vehicle" };
const OUTCOME = { RELEASED: ["ok", "Corridor completed"], REJECTED: ["neutral", "Rejected (false detection)"], CANCELLED: ["warn", "Cancelled"] };
const millis = (t) => (typeof t === "number" ? t : t?.toMillis?.() ?? (typeof t === "string" ? Date.parse(t) : null));
const seconds = (from, to) => (millis(from) && millis(to) ? `${Math.max(0, Math.round((millis(to) - millis(from)) / 1000))} s` : "–");

// Past emergency events for the table: outcome, time to a route decision and how long the corridor ran (KAN-204).
export function describePast(e) {
  const decidedAt = e.routeConfirmedAt || e.rejectedAt;
  return { ...e, outcome: OUTCOME[e.status] || ["neutral", e.status], decision: seconds(e.createdAt, decidedAt),
    corridor: seconds(e.activatedAt, e.releasedAt || e.cancelledAt), stops: (e.route || []).length };
}

// EV-01/EV-02 history (KAN-204): the latest closed emergency events - completed, rejected and cancelled - live.
export default function EmergencyHistory({ limit = 25 }) {
  const [events, setEvents] = useState(null);
  const intersections = useIntersections();
  useEffect(() => watch("EmergencyEvent", { where: (e) => !OPEN_STATUSES.includes(e.status), sort: newest("createdAt"), limit },
    setEvents, () => setEvents([])), [limit]);
  const name = (id) => intersections.find((i) => i.id === id)?.name || id;
  if (events === null) return <p className="text-sm text-ink-faint">Loading history...</p>;
  if (!events.length) return <p className="text-sm text-ink-faint">No past emergency events.</p>;
  return (
    <Table label="Emergency history" head={["Detected", "Vehicle", "Junction", "Outcome", "Decision", "Corridor", "Route"]}>
      {events.map((raw) => {
        const e = describePast(raw);
        return (
          <tr key={e.id}>
            <td className="px-3 py-2 tabular">{millis(e.createdAt) ? new Date(millis(e.createdAt)).toLocaleString() : "–"}</td>
            <td className="px-3 py-2">
              {LABELS[e.label] || e.label}{e.confidence != null && <span className="text-ink-faint"> · {Math.round(e.confidence * 100)}%</span>}
              <DemoBadge workerId={e.workerId} title="Simulated emergency for the demonstration" />
            </td>
            <td className="px-3 py-2">{name(e.intersectionId)}<span className="block text-xs text-ink-faint">{e.approach} approach</span></td>
            <td className="px-3 py-2"><Badge tone={e.outcome[0]}>{e.outcome[1]}</Badge>{e.reason && <span className="block text-xs text-ink-faint">{e.reason}</span>}</td>
            <td className="px-3 py-2 tabular">{e.decision}</td>
            <td className="px-3 py-2 tabular">{e.corridor}</td>
            <td className="px-3 py-2">{e.stops ? `${e.stops} junction${e.stops === 1 ? "" : "s"}` : "–"}</td>
          </tr>
        );
      })}
    </Table>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Bell } from "lucide-react";
import { newest, watch } from "../data.js";
import { TYPE_LABEL } from "../alerts/AnomalyAlerts.jsx";
import { isDemo } from "../DemoBadge.jsx";

const EMERGENCY_LABEL = { ambulance: "Ambulance", "fire engine": "Fire engine", "police vehicle": "Police vehicle" };
const SEVERITY_DOT = { HIGH: "bg-crit", MEDIUM: "bg-high", LOW: "bg-warn" };
const millis = (t) => (typeof t === "number" ? t : t?.toMillis?.() ?? (typeof t === "string" ? Date.parse(t) : 0));

// Recent alerts and emergencies as one newest-first list with unread flags (KAN-202). `read` = { allBefore, ids }:
// everything up to allBefore ("Mark all as read") plus individually opened items counts as read.
export function buildNotifications(anomalies, emergencies, read = { allBefore: 0, ids: [] }, limit = 30) {
  const items = [
    ...anomalies.map((a) => ({ id: `a:${a.id}`, at: millis(a.detectedAt), severity: a.severity || "MEDIUM", demo: isDemo(a.workerId),
      title: TYPE_LABEL[a.type] || a.type, detail: `${a.intersectionId}${a.laneId ? ` · lane ${a.laneId}` : ""} · ${String(a.status || "").toLowerCase()}` })),
    ...emergencies.map((e) => ({ id: `e:${e.id}`, at: millis(e.createdAt), severity: "HIGH", demo: isDemo(e.workerId),
      title: `${EMERGENCY_LABEL[e.label] || e.label || "Emergency vehicle"} detected`, detail: `${e.intersectionId} · ${String(e.status || "").toLowerCase().replace(/_/g, " ")}` })),
  ].sort((x, y) => y.at - x.at).slice(0, limit);
  const ids = new Set(read.ids);
  return items.map((n) => ({ ...n, unread: n.at > read.allBefore && !ids.has(n.id) }));
}

const storageKey = (user) => `tos.notifications.read.${user}`;
function loadRead(user) {
  try { return { allBefore: 0, ids: [], ...JSON.parse(localStorage.getItem(storageKey(user)) || "{}") }; } catch { return { allBefore: 0, ids: [] }; }
}
function saveRead(user, read) {
  try { localStorage.setItem(storageKey(user), JSON.stringify(read)); } catch { /* private mode: read state lasts this session only */ }
}

const ago = (ms, now) => {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(ms).toLocaleDateString();
};

// Header bell (KAN-202): unread count, the latest 30 notifications and read state per user in this browser.
export default function NotificationBell({ user }) {
  const [anomalies, setAnomalies] = useState([]);
  const [emergencies, setEmergencies] = useState([]);
  const [read, setRead] = useState(() => loadRead(user));
  const [open, setOpen] = useState(false);
  const panel = useRef(null);
  useEffect(() => watch("AnomalyAlert", { sort: newest("detectedAt"), limit: 30 }, setAnomalies, () => setAnomalies([])), []);
  useEffect(() => watch("EmergencyEvent", { sort: newest("createdAt"), limit: 20 }, setEmergencies, () => setEmergencies([])), []);
  useEffect(() => setRead(loadRead(user)), [user]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!panel.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  const items = useMemo(() => buildNotifications(anomalies, emergencies, read), [anomalies, emergencies, read]);
  const unread = items.filter((n) => n.unread).length;
  const update = (next) => { setRead(next); saveRead(user, next); };
  const markAll = () => update({ allBefore: Date.now(), ids: [] });
  const markOne = (id) => update({ ...read, ids: [...new Set([...read.ids, id])].slice(-200) });
  const now = Date.now();

  return (
    <div ref={panel} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="relative rounded-lg p-1.5 text-ink-muted hover:bg-raised hover:text-ink">
        <Bell size={18} aria-hidden />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-crit px-1 text-[10px] font-semibold text-white tabular">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="absolute right-0 top-10 z-[900] w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-line bg-panel shadow-xl">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <p className="text-sm font-semibold">Notifications</p>
            <button type="button" onClick={markAll} disabled={!unread} className="text-xs text-accent disabled:text-ink-faint">Mark all as read</button>
          </div>
          {items.length ? (
            <ul className="max-h-96 divide-y divide-line overflow-y-auto" aria-label="Notification history">
              {items.map((n) => (
                <li key={n.id}>
                  <Link to="/alerts" onClick={() => { markOne(n.id); setOpen(false); }} data-unread={n.unread}
                    className={`flex gap-2.5 px-3 py-2 text-sm hover:bg-raised ${n.unread ? "bg-accent/5" : ""}`}>
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${SEVERITY_DOT[n.severity] || "bg-ink-faint"}`} title={`${n.severity} severity`} />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate ${n.unread ? "font-semibold" : ""}`}>{n.title}{n.demo && <span className="ml-1 text-[10px] uppercase text-demo">Demo</span>}</span>
                      <span className="block truncate text-xs text-ink-faint">{n.detail}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-ink-faint tabular">{n.at ? ago(n.at, now) : ""}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="px-3 py-6 text-center text-sm text-ink-faint">No notifications yet.</p>}
          <Link to="/alerts" onClick={() => setOpen(false)} className="block border-t border-line px-3 py-2 text-center text-xs text-accent hover:bg-raised">Open alert centre</Link>
        </div>
      )}
    </div>
  );
}

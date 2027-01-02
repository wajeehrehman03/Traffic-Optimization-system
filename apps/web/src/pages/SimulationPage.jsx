import { useEffect, useMemo, useState } from "react";
import { AlertOctagon, ArrowDownWideNarrow, CameraOff, Car, Construction, Pause, Play, RotateCcw, Siren, Square, TrafficCone, Undo2, Waves } from "lucide-react";
import { Link } from "react-router-dom";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { byId, watch, watchOne } from "../data.js";
import { Badge, Button, Card, Field, PageHeader, inputClass, useToast } from "../ui/index.jsx";

const millis = (t) => (typeof t === "number" ? t : t?.toMillis?.() ?? null);
export const STATUS_TONE = { RUNNING: "ok", PAUSED: "warn", STOPPED: "neutral" };
const PROFILES = [["normal", "Normal", "Follows the Lahore time-of-day curve"], ["peak", "Peak hour", "Evening rush-hour demand"],
  ["heavy", "Heavy congestion", "Rush hour with 25 % more demand"]];
const SCENARIOS = [
  ["emergency", "Emergency vehicle", Siren, "Ambulance detected on the west approach; confirm its route in Alerts to run the green corridor."],
  ["accident", "Accident", AlertOctagon, "Blocks a lane for 5 minutes and raises a high-severity alert."],
  ["camera_failure", "Camera failure", CameraOff, "The junction's camera goes offline for 5 minutes (no data, data-quality alert)."],
  ["congestion", "Congestion surge", Waves, "Demand surge for 5 minutes with a congestion alert."],
  ["stationary_vehicle", "Stationary vehicle", Car, "A vehicle stops near the stop line; queue builds for 5 minutes."],
  ["road_blockage", "Road blockage", Construction, "One lane occupied without movement for 5 minutes (high severity)."],
  ["wrong_way", "Wrong-way driving", Undo2, "A tracked vehicle moves against the lane direction (high severity)."],
  ["sudden_drop", "Sudden traffic drop", ArrowDownWideNarrow, "Flow falls to ~30 % of normal for 5 minutes (upstream closure)."],
];

export function remaining(untilMs, now) {
  if (!untilMs) return null;
  const s = Math.max(0, Math.round((untilMs - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// Live Demo Mode record (Amplify Data subscription).
export function useSimulation() {
  const [sim, setSim] = useState(null);
  useEffect(() => watchOne("Simulation", "demo", (s) => setSim(s || { status: "STOPPED" })), []);
  return sim;
}

// Demo Mode control page (KAN-196): the simulation engine and the scenario triggers used in demonstrations.
export default function SimulationPage() {
  const { getToken, profile: me } = useAuth();
  const toast = useToast();
  const sim = useSimulation();
  const [intersections, setIntersections] = useState([]);
  useEffect(() => watch("Intersection", { sort: byId }, setIntersections), []);
  const [form, setForm] = useState({ profile: "normal", minutes: 60, intersectionId: "INT-007" });
  const [busy, setBusy] = useState(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const names = useMemo(() => Object.fromEntries(intersections.map((i) => [i.id, i.name])), [intersections]);
  const status = sim?.status || "STOPPED";
  const canControl = ["ADMIN", "OPERATOR"].includes(me.role);

  const call = async (label, path, body) => {
    setBusy(label);
    try {
      await apiFetch(path, { method: "POST", token: await getToken(), body });
      toast.push({ tone: "ok", text: `${label}: done` });
    } catch (err) {
      toast.push({ tone: "error", text: `${label} failed (${err.code || err.message})` });
    } finally {
      setBusy(null);
    }
  };
  const act = (action, label, extra = {}) => call(label, "/simulation", { action, ...extra });
  const effects = (sim?.state?.effects || []).filter((e) => millis(e.until) > now || e.until > now);
  const corridors = sim?.state?.corridors || [];

  return (
    <div className="space-y-5">
      <PageHeader icon={TrafficCone} title="Demo Mode" subtitle="Simulated traffic for every junction, sent through the real ingest pipeline and labelled as demo data"
        actions={<Badge tone={STATUS_TONE[status]} dot>{status === "RUNNING" ? "Running" : status === "PAUSED" ? "Paused" : "Stopped"}</Badge>} />

      <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
        <Card title="Simulation engine" subtitle={status !== "STOPPED" ? `Profile ${sim?.profile} · ends in ${remaining(millis(sim?.until), now) || "–"}` : "Not running"}>
          <div className="space-y-4">
            <fieldset disabled={!canControl}>
              <legend className="mb-2 text-xs font-medium text-ink-muted">Traffic profile</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {PROFILES.map(([key, label, hint]) => (
                  <button key={key} type="button" aria-pressed={form.profile === key}
                    onClick={() => { setForm((f) => ({ ...f, profile: key })); if (status !== "STOPPED") act("profile", "Profile", { profile: key }); }}
                    className={`rounded-lg border p-3 text-left text-sm ${form.profile === key ? "border-accent bg-accent/10" : "border-line hover:border-ink-faint"}`}>
                    <p className="font-medium">{label}</p><p className="mt-0.5 text-xs text-ink-faint">{hint}</p>
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Duration">
                <select value={form.minutes} onChange={(e) => setForm((f) => ({ ...f, minutes: Number(e.target.value) }))} className={inputClass} disabled={!canControl}>
                  {[15, 30, 60, 120, 180].map((m) => <option key={m} value={m}>{m} minutes</option>)}
                </select>
              </Field>
              <Button variant="primary" icon={Play} disabled={!canControl || busy} onClick={() => act("start", "Start", { profile: form.profile, minutes: form.minutes })}>
                {status === "STOPPED" ? "Start" : "Restart"}
              </Button>
              {status === "RUNNING" && <Button icon={Pause} disabled={!canControl || busy} onClick={() => act("pause", "Pause")}>Pause</Button>}
              {status === "PAUSED" && <Button icon={Play} disabled={!canControl || busy} onClick={() => act("resume", "Resume")}>Resume</Button>}
              <Button icon={Square} disabled={!canControl || busy || status === "STOPPED"} onClick={() => act("stop", "Stop")}>Stop</Button>
              <Button variant="ghost" icon={RotateCcw} disabled={!canControl || busy} onClick={() => act("reset", "Reset")}>Reset</Button>
            </div>
            <p className="text-xs text-ink-faint">Demo Mode switches itself off at the end time. While it runs, manual overrides and confirmed emergency routes on
              simulated junctions are executed by the engine exactly like a camera-site worker would.</p>
          </div>
        </Card>

        <Card title="Scenarios" subtitle="One-click events for demonstrations (needs Demo Mode running)">
          <div className="space-y-3">
            <Field label="Intersection">
              <select value={form.intersectionId} onChange={(e) => setForm((f) => ({ ...f, intersectionId: e.target.value }))} className={`${inputClass} w-full`} disabled={!canControl}>
                {intersections.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.id}) · {i.area}</option>)}
              </select>
            </Field>
            <div className="grid gap-2 sm:grid-cols-2">
              {SCENARIOS.map(([type, label, Icon, hint]) => (
                <button key={type} type="button" disabled={!canControl || busy || status === "STOPPED"} title={hint}
                  onClick={() => call(label, "/simulation/scenario", { type, intersectionId: form.intersectionId })}
                  className="flex items-start gap-3 rounded-lg border border-line p-3 text-left text-sm hover:border-ink-faint disabled:opacity-50">
                  <Icon size={18} className={type === "emergency" ? "text-emergency" : type === "camera_failure" ? "text-warn" : "text-crit"} aria-hidden />
                  <span><span className="font-medium">{label}</span><span className="mt-0.5 block text-xs text-ink-faint">{hint}</span></span>
                </button>
              ))}
            </div>
            <p className="text-xs text-ink-muted">After an emergency, open <Link to="/alerts" className="text-accent hover:underline">Alerts</Link> to review the detection and confirm the route.</p>
          </div>
        </Card>
      </div>

      <Card title="Active scenario effects" subtitle="Accidents, surges and camera failures currently applied by the engine">
        {effects.length || corridors.length ? (
          <ul className="divide-y divide-line text-sm">
            {effects.map((e) => (
              <li key={`${e.type}-${e.intersectionId}-${e.until}`} className="flex items-center justify-between py-2">
                <span>{e.type === "camera_failure" ? "Camera failure" : e.type === "drop" ? "Traffic drop" : "Lane blockage / surge"} · {names[e.intersectionId] || e.intersectionId}</span>
                <span className="text-xs text-ink-faint tabular">ends in {remaining(millis(e.until) ?? e.until, now)}</span>
              </li>
            ))}
            {corridors.map((c) => (
              <li key={c.eventId} className="flex items-center justify-between py-2">
                <span className="flex items-center gap-2"><Siren size={14} className="text-emergency" aria-hidden />Green corridor · {c.route.map((r) => names[r.intersectionId] || r.intersectionId).join(" → ")}</span>
                <span className="text-xs text-ink-faint tabular">releases in {remaining(c.releaseAt, now)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-ink-muted">None.</p>}
      </Card>
    </div>
  );
}

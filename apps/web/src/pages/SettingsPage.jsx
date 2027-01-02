import { useEffect, useState } from "react";
import { Settings as SettingsIcon } from "lucide-react";
import { PageHeader } from "../ui/index.jsx";
import { watchOne } from "../data.js";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";

const DEFAULTS = { emergencyThreshold: 0.5, emergencyFrames: 3 };
const ERRORS = {
  invalid_threshold: "The threshold must be between 0.30 and 0.95.",
  invalid_frames: "Confirmation frames must be a whole number from 1 to 10.",
};
const fmt = (ts) => { const ms = ts?.toMillis?.() ?? ts; return ms ? new Date(ms).toLocaleString("en-GB", { timeZone: "Asia/Karachi", hour12: false }) : "never"; };

// PID8 - System settings (EV-03): emergency vehicle confirmation threshold and frames.
export function SettingsView({ settings, onSave }) {
  const current = { ...DEFAULTS, ...settings };
  const [threshold, setThreshold] = useState(String(current.emergencyThreshold));
  const [frames, setFrames] = useState(String(current.emergencyFrames));
  const [msg, setMsg] = useState(null);
  useEffect(() => { setThreshold(String(current.emergencyThreshold)); setFrames(String(current.emergencyFrames)); },
    [current.emergencyThreshold, current.emergencyFrames]);

  async function save(e) {
    e.preventDefault();
    setMsg(null);
    try {
      await onSave({ emergencyThreshold: Number(threshold), emergencyFrames: Number(frames) });
      setMsg({ ok: true, text: "Saved. The detection worker uses the new values from its next update." });
    } catch (err) {
      setMsg({ ok: false, text: ERRORS[err.code] || "Could not save the settings." });
    }
  }

  return (
    <form onSubmit={save} className="bg-panel border border-line rounded-lg p-4 max-w-xl space-y-4" aria-label="System settings">
      <h2 className="font-semibold">System settings</h2>
      <fieldset className="space-y-3">
        <legend className="text-sm text-ink-muted">Emergency vehicle detection</legend>
        <label className="block text-sm">Confidence threshold
          <input type="number" step="0.05" min="0.3" max="0.95" value={threshold} onChange={(e) => setThreshold(e.target.value)}
            className="mt-1 w-32 rounded bg-raised border border-line px-2 py-1 text-ink" />
          <span className="block text-xs text-ink-faint">An ambulance, fire engine or police vehicle counts only at or above this detection confidence.</span>
        </label>
        <label className="block text-sm">Confirmation frames
          <input type="number" min="1" max="10" value={frames} onChange={(e) => setFrames(e.target.value)}
            className="mt-1 w-32 rounded bg-raised border border-line px-2 py-1 text-ink" />
          <span className="block text-xs text-ink-faint">Consecutive frames needed before an emergency vehicle is confirmed.</span>
        </label>
      </fieldset>
      <p className="text-xs text-ink-faint" aria-label="Last change">Last changed {fmt(settings?.updatedAt)} by {settings?.updatedBy || "-"}</p>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-ok" : "text-crit"}`}>{msg.text}</p>}
      <button className="rounded-lg bg-accent text-canvas hover:bg-accent-strong px-4 py-1.5 font-medium">Save</button>
    </form>
  );
}

export default function SettingsPage() {
  const { getToken } = useAuth();
  const [settings, setSettings] = useState(null);
  useEffect(() => watchOne("Setting", "system", (s) => setSettings(s || {})), []);
  const save = async (body) => apiFetch("/admin/settings", { method: "PATCH", token: await getToken(), body });
  return (
    <div className="space-y-5">
      <PageHeader icon={SettingsIcon} title="Settings" subtitle="Emergency detection threshold and confirmation frames (EV-03)" />
      <SettingsView settings={settings} onSave={save} />
    </div>
  );
}

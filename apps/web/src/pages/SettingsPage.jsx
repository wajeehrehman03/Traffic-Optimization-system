import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase.js";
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
    <form onSubmit={save} className="bg-slate-900 border border-slate-800 rounded-lg p-4 max-w-xl space-y-4" aria-label="System settings">
      <h2 className="font-semibold">System settings</h2>
      <fieldset className="space-y-3">
        <legend className="text-sm text-slate-300">Emergency vehicle detection</legend>
        <label className="block text-sm">Confidence threshold
          <input type="number" step="0.05" min="0.3" max="0.95" value={threshold} onChange={(e) => setThreshold(e.target.value)}
            className="mt-1 w-32 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-slate-100" />
          <span className="block text-xs text-slate-500">An ambulance, fire engine or police vehicle counts only at or above this detection confidence.</span>
        </label>
        <label className="block text-sm">Confirmation frames
          <input type="number" min="1" max="10" value={frames} onChange={(e) => setFrames(e.target.value)}
            className="mt-1 w-32 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-slate-100" />
          <span className="block text-xs text-slate-500">Consecutive frames needed before an emergency vehicle is confirmed.</span>
        </label>
      </fieldset>
      <p className="text-xs text-slate-500" aria-label="Last change">Last changed {fmt(settings?.updatedAt)} by {settings?.updatedBy || "-"}</p>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-green-400" : "text-red-400"}`}>{msg.text}</p>}
      <button className="rounded-md bg-sky-600 hover:bg-sky-500 px-4 py-1.5 font-medium">Save</button>
    </form>
  );
}

export default function SettingsPage() {
  const { getToken } = useAuth();
  const [settings, setSettings] = useState(null);
  useEffect(() => onSnapshot(doc(db, "settings", "system"), (s) => setSettings(s.exists() ? s.data() : {})), []);
  const save = async (body) => apiFetch("/admin/settings", { method: "PATCH", token: await getToken(), body });
  return <SettingsView settings={settings} onSave={save} />;
}

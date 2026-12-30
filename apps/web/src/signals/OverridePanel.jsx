import { useEffect, useState } from "react";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { signalStage } from "./signalModel.js";

const DURATIONS = [1, 5, 10, 15, 30];   // minutes
const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

// PID4 - Manual override (DM-03): hold one phase green for a set time, with confirmation and auto-release.
export function OverrideView({ intersection, signal, now, onSend }) {
  const [phase, setPhase] = useState("NS");
  const [minutes, setMinutes] = useState(5);
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [msg, setMsg] = useState(null);
  const s = signalStage(signal, now);
  const active = s?.mode === "MANUAL";

  async function send(kind) {
    setMsg(null);
    try {
      if (kind === "override") await onSend("override", { phase, durationSec: minutes * 60, reason });
      else await onSend("release", {});
      setMsg({ ok: true, text: kind === "override"
        ? "Override sent. The junction clears the current green safely, then holds the selected phase."
        : "Release sent. The adaptive controller takes over again." });
    } catch (err) {
      setMsg({ ok: false, text: { invalid_duration: "Choose 1 to 30 minutes.", forbidden: "Only operators and administrators can override." }[err.code] || "Could not send the command." });
    }
    setConfirming(false);
  }

  return (
    <section aria-label="Manual override" className="space-y-3">
      <h3 className="font-semibold">Manual override</h3>
      {active && (
        <div className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm" role="status">
          Manual override active: <strong>{s.phase}</strong> green, releases in <strong>{fmt(s.remainingSec ?? 0)}</strong>.
          <button onClick={() => send("release")} className="ml-3 rounded border border-amber-400 px-2 py-0.5 text-amber-200 hover:bg-amber-500/20">Release now</button>
        </div>
      )}
      {!confirming ? (
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <fieldset className="flex gap-2">
            <legend className="sr-only">Phase</legend>
            {["NS", "EW"].map((p) => (
              <button key={p} type="button" aria-pressed={phase === p} onClick={() => setPhase(p)}
                className={`rounded-md border px-3 py-1 ${phase === p ? "border-sky-500 text-sky-300" : "border-slate-700"}`}>
                {p === "NS" ? "North-South" : "East-West"} green
              </button>
            ))}
          </fieldset>
          <label className="text-xs text-slate-400">Duration
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="ml-2 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-sm text-slate-100">
              {DURATIONS.map((m) => <option key={m} value={m}>{m} min</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-400 grow">Reason
            <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. accident clearance"
              className="ml-2 w-56 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-sm text-slate-100" />
          </label>
          <button onClick={() => setConfirming(true)} className="rounded-md bg-amber-600 hover:bg-amber-500 px-3 py-1 font-medium">Override</button>
        </div>
      ) : (
        <div role="alertdialog" aria-label="Confirm override" className="rounded-md border border-slate-700 p-3 text-sm space-y-2">
          <p>Hold <strong>{phase === "NS" ? "North-South" : "East-West"}</strong> green at <strong>{intersection.name}</strong> for {minutes} min?
            The current green ends through the normal yellow and all-red first. Control returns to the adaptive controller automatically.</p>
          <div className="flex gap-2">
            <button onClick={() => send("override")} className="rounded-md bg-amber-600 hover:bg-amber-500 px-3 py-1">Confirm</button>
            <button onClick={() => setConfirming(false)} className="rounded-md border border-slate-700 px-3 py-1">Cancel</button>
          </div>
        </div>
      )}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-xs ${msg.ok ? "text-green-400" : "text-red-400"}`}>{msg.text}</p>}
    </section>
  );
}

export default function OverridePanel({ intersection, signal }) {
  const { getToken } = useAuth();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const send = async (kind, body) =>
    apiFetch(`/signals/${intersection.id}/${kind}`, { method: "POST", token: await getToken(), body });
  return <OverrideView intersection={intersection} signal={signal} now={now} onSend={send} />;
}

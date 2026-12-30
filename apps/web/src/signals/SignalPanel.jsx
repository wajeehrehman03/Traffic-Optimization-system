import { useEffect, useState } from "react";
import { signalStage } from "./signalModel.js";

const LAMP = { GREEN: "#22c55e", YELLOW: "#facc15", RED: "#ef4444" };
const MODE_LABEL = { ADAPTIVE: "Adaptive", MANUAL: "Manual override", EMERGENCY: "Emergency corridor", FIXED_FALLBACK: "Fixed-time" };

// Live signal state per approach with the remaining seconds (SC-02). Re-renders every 250 ms for the countdown.
export default function SignalPanel({ signal, now: fixedNow }) {
  const [now, setNow] = useState(() => fixedNow ?? Date.now());
  useEffect(() => {
    if (fixedNow !== undefined) return undefined;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [fixedNow]);

  const s = signalStage(signal, fixedNow ?? now);
  if (!s) return <p className="text-xs text-slate-500">No signal data for this intersection.</p>;
  return (
    <section aria-label="Signal state" className="space-y-2">
      <div className="flex items-baseline justify-between">
        <h4 className="text-xs uppercase tracking-wide text-slate-500">Signals · {MODE_LABEL[s.mode] || s.mode}</h4>
        <span className="text-sm text-slate-200" aria-label="Remaining">
          {s.stage === "WAITING" ? `waiting for update (${s.staleSec} s)` : `${s.phase} ${s.stage.replace("_", "-")} · ${s.remainingSec} s`}
        </span>
      </div>
      <ul className="grid grid-cols-4 gap-2">
        {["N", "E", "S", "W"].map((a) => (
          <li key={a} className="flex flex-col items-center rounded-md border border-slate-800 py-1.5" data-approach={a} data-light={s.approaches[a]}>
            <span className="h-4 w-4 rounded-full" style={{ background: LAMP[s.approaches[a]] }} />
            <span className="mt-1 text-xs text-slate-300">{a} · {s.approaches[a]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

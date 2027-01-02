import { useEffect, useState } from "react";
import { signalPlan } from "@tos/shared/signalPlan";
import { Badge } from "../ui/index.jsx";
import { signalStage } from "./signalModel.js";

const LAMPS = [["RED", "#ef4444"], ["YELLOW", "#facc15"], ["GREEN", "#22c55e"]];
const MODE_LABEL = { ADAPTIVE: "Adaptive", MANUAL: "Manual override", EMERGENCY: "Emergency corridor", FIXED_FALLBACK: "Fixed-time" };
const MODE_TONE = { ADAPTIVE: "accent", MANUAL: "warn", EMERGENCY: "emergency", FIXED_FALLBACK: "neutral" };
const APPROACHES = ["N", "E", "S", "W"];

function useTicker(fixedNow) {
  const [now, setNow] = useState(() => fixedNow ?? Date.now());
  useEffect(() => {
    if (fixedNow !== undefined) return undefined;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [fixedNow]);
  return fixedNow ?? now;
}

// One signal head: housing with red / yellow / green lamps, the active lamp lit with a glow (SC-03).
export function SignalHead({ approach, light, size = "md" }) {
  const d = size === "sm" ? "size-3.5" : "size-6";
  return (
    <div className="flex flex-col items-center gap-1.5" data-approach={approach} data-light={light}>
      <div className={`flex flex-col gap-1 rounded-lg border border-line bg-black/60 ${size === "sm" ? "p-1" : "p-1.5"}`}>
        {LAMPS.map(([name, colour]) => {
          const on = light === name || (light === "ALL_RED" && name === "RED");
          return <span key={name} className={`${d} rounded-full transition-all duration-300`}
            style={{ background: on ? colour : `${colour}22`, boxShadow: on ? `0 0 12px 2px ${colour}99` : "none" }} />;
        })}
      </div>
      <span className="text-xs font-medium text-ink-muted">{approach}</span>
    </div>
  );
}

// Compact live signal state (map sidebar and summaries): heads per approach and the remaining seconds (SC-02).
export default function SignalPanel({ signal, now: fixedNow }) {
  const now = useTicker(fixedNow);
  const s = signalStage(signal, now);
  if (!s) return <p className="text-xs text-ink-faint">No signal data for this intersection.</p>;
  return (
    <section aria-label="Signal state" className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-xs uppercase tracking-wide text-ink-faint">Signals · {MODE_LABEL[s.mode] || s.mode}</h4>
        <span className="text-sm tabular" aria-label="Remaining">
          {s.stage === "WAITING" ? `waiting for update (${s.staleSec} s)` : `${s.phase} ${s.stage.replace("_", "-")} · ${s.remainingSec} s`}
        </span>
      </div>
      <div className="flex justify-around rounded-lg border border-line bg-raised/40 py-2">
        {APPROACHES.map((a) => <SignalHead key={a} approach={a} light={s.approaches[a]} size="sm" />)}
      </div>
    </section>
  );
}

// Countdown ring for the current stage.
function Countdown({ remaining, total, colour }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const frac = total ? Math.max(0, Math.min(1, remaining / total)) : 0;
  return (
    <svg viewBox="0 0 80 80" className="size-24" role="img" aria-label={`${remaining} seconds remaining`}>
      <circle cx="40" cy="40" r={r} fill="none" stroke="#233047" strokeWidth="6" />
      <circle cx="40" cy="40" r={r} fill="none" stroke={colour} strokeWidth="6" strokeLinecap="round" strokeDasharray={c}
        strokeDashoffset={c * (1 - frac)} transform="rotate(-90 40 40)" style={{ transition: "stroke-dashoffset 250ms linear" }} />
      <text x="40" y="44" textAnchor="middle" className="fill-ink" style={{ fontSize: 18, fontWeight: 600 }}>{remaining}s</text>
    </svg>
  );
}

// Full signal control view for the intersection page (KAN-191): animated heads, countdown, current and next phase,
// lane-wise counts and queues, current vs recommended green from the adaptive controller (KAN-182) and its decision.
export function SignalControlPanel({ state, limits, now: fixedNow }) {
  const now = useTicker(fixedNow);
  const s = signalStage(state?.signal, now);
  const plan = signalPlan(state, limits, now);
  if (!s) return <p className="text-sm text-ink-faint">No signal data for this intersection.</p>;
  const stageColour = s.stage === "GREEN" ? "#22c55e" : s.stage === "YELLOW" ? "#facc15" : "#ef4444";
  const total = s.stage === "GREEN" ? plan.currentGreenS : s.stage === "YELLOW" ? state.signal.yellowSec ?? 3 : state.signal.allRedSec ?? 2;
  const lanes = Object.entries(state?.lanes || {}).sort(([a], [b]) => APPROACHES.indexOf(a[0]) - APPROACHES.indexOf(b[0]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Badge tone={MODE_TONE[s.mode] || "neutral"} dot>{MODE_LABEL[s.mode] || s.mode}</Badge>
        <span className="text-sm tabular" aria-label="Remaining">
          {s.stage === "WAITING" ? `waiting for update (${s.staleSec} s)` : `${s.phase} ${s.stage.replace("_", "-")} · ${s.remainingSec} s`}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-around gap-4 rounded-xl border border-line bg-raised/30 p-4">
        <div className="grid grid-cols-3 grid-rows-3 place-items-center gap-1" aria-label="Signal heads">
          <span /> <SignalHead approach="N" light={s.approaches.N} /> <span />
          <SignalHead approach="W" light={s.approaches.W} />
          <span className="grid size-10 place-items-center rounded-md border border-dashed border-line text-[10px] text-ink-faint">junction</span>
          <SignalHead approach="E" light={s.approaches.E} />
          <span /> <SignalHead approach="S" light={s.approaches.S} /> <span />
        </div>
        <div className="flex flex-col items-center gap-2">
          {s.stage !== "WAITING" && <Countdown remaining={s.remainingSec} total={total} colour={stageColour} />}
          <p className="text-sm"><span className="text-ink-muted">Now</span> <strong>{s.phase}</strong> {s.stage.replace("_", "-").toLowerCase()}
            {plan.next && <> · <span className="text-ink-muted">next</span> <strong>{plan.next}</strong></>}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-lg border border-line p-3"><p className="text-xs text-ink-faint">Current green</p><p className="text-xl font-semibold tabular">{plan.currentGreenS ?? "–"} s</p></div>
        <div className="rounded-lg border border-line p-3"><p className="text-xs text-ink-faint">Recommended green</p><p className="text-xl font-semibold tabular">{plan.recommendedGreenS ?? "–"} s</p>
          <p className="text-[11px] text-ink-faint">min + 2 s × queued, limits {limits?.minGreenSec ?? 10}-{limits?.maxGreenSec ?? 60} s</p></div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-line">
        <table aria-label="Lanes" className="w-full text-sm">
          <thead className="bg-raised text-xs uppercase text-ink-faint"><tr><th className="px-3 py-2 text-left">Lane</th><th className="px-3 py-2 text-right">Vehicles</th><th className="px-3 py-2 text-right">Queue</th><th className="px-3 py-2 text-left">Density</th></tr></thead>
          <tbody className="divide-y divide-line">
            {lanes.map(([id, l]) => (
              <tr key={id}>
                <td className="px-3 py-1.5">{id} <span className="text-xs text-ink-faint">({id[0] === "N" || id[0] === "S" ? "NS" : "EW"})</span></td>
                <td className="px-3 py-1.5 text-right tabular">{l.count ?? "–"}</td>
                <td className="px-3 py-1.5 text-right tabular">{l.queue ?? "–"}</td>
                <td className="px-3 py-1.5"><div className="flex items-center gap-2"><div className="h-1.5 w-20 rounded-full bg-raised"><div className="h-1.5 rounded-full bg-accent transition-all duration-500" style={{ width: `${Math.round((l.density ?? 0) * 100)}%` }} /></div><span className="text-xs tabular">{Math.round((l.density ?? 0) * 100)}%</span></div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="rounded-lg border border-line bg-raised/30 p-3 text-xs">
        <p className="mb-1 font-medium text-ink">Adaptive controller (Algorithm 6)</p>
        <p className="text-ink-muted">Priority score NS {plan.phases.NS.score} · EW {plan.phases.EW.score}</p>
        <p className="mt-1 text-ink-muted">{plan.decision}</p>
      </div>
    </div>
  );
}

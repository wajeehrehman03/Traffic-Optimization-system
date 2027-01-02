// Adaptive signal controller (Algorithm 6, SC-01) in JavaScript, for the dashboard's signal insights (KAN-182).
// Same formula and constants as worker/tos_worker/controller.py and signals.py:
//   Score_p = 0.40 x D_p + 0.35 x Q_p + 0.25 x min(W_p / 120 s, 1)
//   green for a phase = min green + 2 s x queued vehicles, clamped to the junction's green limits
// D = densest lane of the phase, Q = longest queue / lane capacity (60 m detection zone / 7.5 m per vehicle = 8),
// W = how long the phase has been waiting on red.
export const WEIGHTS = Object.freeze({ density: 0.40, queue: 0.35, wait: 0.25 });
export const WAIT_NORMALISER_S = 120;
export const SECONDS_PER_QUEUED_VEHICLE = 2;
export const LANE_CAPACITY = 60 / 7.5;
export const PHASES = ["NS", "EW"];
const PHASE_OF = { N: "NS", S: "NS", E: "EW", W: "EW" };

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round2 = (x) => Math.round(x * 100) / 100;
const ms = (t) => (typeof t === "number" ? t : typeof t === "string" ? Date.parse(t) : t?.toMillis?.() ?? null);

// lanes: { N1: { density, count, queue }, ... } -> per-phase measures.
export function phaseMeasures(lanes = {}, waitS = {}) {
  const out = Object.fromEntries(PHASES.map((p) => [p, { D: 0, Q: 0, W: waitS[p] || 0, queued: 0 }]));
  for (const [laneId, l] of Object.entries(lanes)) {
    const m = out[PHASE_OF[laneId[0]]];
    if (!m) continue;
    m.D = Math.max(m.D, clamp(l.density ?? 0, 0, 1));
    m.Q = Math.max(m.Q, clamp((l.queue ?? 0) / LANE_CAPACITY, 0, 1));
    m.queued += l.queue ?? 0;
  }
  return out;
}

export function score(m) {
  return WEIGHTS.density * m.D + WEIGHTS.queue * m.Q + WEIGHTS.wait * Math.min(m.W / WAIT_NORMALISER_S, 1);
}

export function recommendedGreen(m, { minGreenSec = 10, maxGreenSec = 60 } = {}) {
  return clamp(Math.round(minGreenSec + SECONDS_PER_QUEUED_VEHICLE * m.queued), minGreenSec, maxGreenSec);
}

// Insight for one junction from its live state: per-phase score and recommended green, the phase the controller
// would serve next, and the current green compared with the recommendation.
export function signalPlan(state, limits = {}, nowMs = Date.now()) {
  const signal = state?.signal;
  const current = PHASES.includes(signal?.phase) ? signal.phase : null;
  const start = ms(signal?.greenStart);
  const end = ms(signal?.greenEndsAt);
  // The phase on red has waited at least since the current green started.
  const waitS = Object.fromEntries(PHASES.map((p) => [p, current && p !== current && start ? Math.max(0, (nowMs - start) / 1000) : 0]));
  const measures = phaseMeasures(state?.lanes, waitS);
  const phases = Object.fromEntries(PHASES.map((p) => [p, { ...measures[p], score: round2(score(measures[p])), recommendedGreenS: recommendedGreen(measures[p], limits) }]));
  const other = current ? PHASES.find((p) => p !== current) : null;
  const best = PHASES.reduce((a, b) => (phases[b].score > phases[a].score ? b : a));
  const currentGreenS = signal?.greenSec ?? (start && end ? Math.round((end - start) / 1000) : null);
  let decision = "No signal data";
  if (current) {
    decision = phases[other].score > phases[current].score
      ? `${other} has the higher priority (${phases[other].score} > ${phases[current].score}) - switch at the end of this green`
      : `${current} keeps the priority (${phases[current].score} >= ${phases[other].score}) - extend in 5 s steps up to max green`;
  }
  return { current, next: other, best, phases, currentGreenS, recommendedGreenS: current ? phases[current].recommendedGreenS : null, decision,
    mode: signal?.mode || null };
}

// Derives the current signal stage and countdown from currentTrafficState.signal (SC-02).
// The worker writes one document per phase change; GREEN -> YELLOW -> ALL_RED timing follows from greenEndsAt and the
// clearance times, so the countdown needs no further Firestore writes.

const APPROACH_PHASE = { N: "NS", S: "NS", E: "EW", W: "EW" };
// Firestore Timestamp, epoch ms, or ISO string (Amplify Data keeps times inside the JSON signal field as strings).
const millis = (t) => (typeof t === "number" ? t : typeof t === "string" ? (Number.isNaN(Date.parse(t)) ? null : Date.parse(t)) : t?.toMillis?.() ?? null);

export function signalStage(signal, now = Date.now()) {
  const greenEnd = millis(signal?.greenEndsAt);
  if (!signal?.phase || greenEnd === null) return null;
  // A green announced ahead of time (simulation engine): until it starts, the other phase of the two-phase plan
  // finishes its green, then 3 s yellow and 2 s all-red (the announced start is the end of that clearance).
  const greenStart = millis(signal.greenStart);
  if (greenStart !== null && now < greenStart) {
    const previous = signal.phase === "NS" ? "EW" : "NS";
    const redStart = greenStart - (signal.allRedSec ?? 2) * 1000;
    const yellowStart = redStart - (signal.yellowSec ?? 3) * 1000;
    const [stage, endsAt] = now < yellowStart ? ["GREEN", yellowStart] : now < redStart ? ["YELLOW", redStart] : ["ALL_RED", greenStart];
    return { phase: previous, mode: signal.mode, stage, remainingSec: Math.max(0, Math.ceil((endsAt - now) / 1000)), staleSec: 0,
      approaches: Object.fromEntries(Object.entries(APPROACH_PHASE).map(([a, p]) => [a, stage !== "ALL_RED" && p === previous ? stage : "RED"])) };
  }
  const yellowEnd = greenEnd + (signal.yellowSec ?? 3) * 1000;
  const allRedEnd = yellowEnd + (signal.allRedSec ?? 2) * 1000;
  let stage;
  let endsAt;
  if (now < greenEnd) [stage, endsAt] = ["GREEN", greenEnd];
  else if (now < yellowEnd) [stage, endsAt] = ["YELLOW", yellowEnd];
  else if (now < allRedEnd) [stage, endsAt] = ["ALL_RED", allRedEnd];
  else [stage, endsAt] = ["WAITING", null];   // next phase change not received yet (worker offline or delayed)

  const approaches = Object.fromEntries(Object.entries(APPROACH_PHASE).map(([a, p]) => {
    if (p !== signal.phase || stage === "ALL_RED" || stage === "WAITING") return [a, "RED"];
    return [a, stage];
  }));
  return {
    phase: signal.phase, mode: signal.mode, stage, approaches,
    remainingSec: endsAt === null ? null : Math.max(0, Math.ceil((endsAt - now) / 1000)),
    staleSec: stage === "WAITING" ? Math.round((now - allRedEnd) / 1000) : 0,
  };
}

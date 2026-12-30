"""Signal service (S3-3): drives the junction's traffic light in SUMO through TraCI and reports every phase change.

Two phases: NS (north/south approaches green) and EW. Each change runs the safe clearance - 3 s yellow, then 2 s
all-red - before the next green; clearance is never skipped. Green times stay within the intersection's minimum and
maximum green (SC-03). Until the adaptive controller (SC-01) is enabled the plan is fixed-time, reported with source
FIXED_FALLBACK.

One event is reported per phase change; it carries the green duration and clearance times, so the dashboard derives
the GREEN -> YELLOW -> RED countdown itself without a Firestore write per stage (Spark-plan write budget).
"""
from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone

PHASES = ("NS", "EW")
YELLOW_S = 3
ALL_RED_S = 2
DEFAULT_GREEN_S = 30
APPROACH_PHASE = {"N": "NS", "S": "NS", "E": "EW", "W": "EW"}


def iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


@dataclass
class GreenLimits:
    min_green_s: int = 10
    max_green_s: int = 60

    def clamp(self, seconds: float) -> int:
        return int(min(self.max_green_s, max(self.min_green_s, round(seconds))))


class FixedTimePlan:
    """Alternates NS and EW with a fixed green, clamped to the configured limits."""

    def __init__(self, green_s: int = DEFAULT_GREEN_S):
        self.green_s = green_s

    def next_green(self, phase: str, limits: GreenLimits) -> tuple[int, str, str]:
        return limits.clamp(self.green_s), "FIXED_FALLBACK", "fixed-time plan (adaptive controller not enabled)"


class JunctionClock:
    """Phase/stage state machine in simulation seconds, independent of SUMO so it can be tested directly."""

    def __init__(self, intersection_id: str, plan=None, limits: GreenLimits | None = None, on_change=None):
        self.intersection_id = intersection_id
        self.plan = plan or FixedTimePlan()
        self.limits = limits or GreenLimits()
        self.on_change = on_change or (lambda event: None)
        self.phase = PHASES[0]
        self.stage = "GREEN"
        self.stage_left = 0
        self.seq = 0
        self.changes = 0

    def start(self, now: float) -> None:
        self._begin_green(PHASES[0], None, now)

    def _begin_green(self, phase: str, old: str | None, now: float) -> None:
        green, source, reason = self.plan.next_green(phase, self.limits)
        self.phase, self.stage, self.stage_left = phase, "GREEN", green
        self.seq += 1
        self.changes += 1
        self.on_change({
            "intersectionId": self.intersection_id, "seq": self.seq, "ts": iso(now), "oldPhase": old or "NONE",
            "newPhase": phase, "source": source, "reason": reason, "greenSec": green, "yellowSec": YELLOW_S,
            "allRedSec": ALL_RED_S,
        })

    def tick(self, now: float) -> None:
        """Advance one simulation second."""
        self.stage_left -= 1
        if self.stage_left > 0:
            return
        if self.stage == "GREEN":
            self.stage, self.stage_left = "YELLOW", YELLOW_S
        elif self.stage == "YELLOW":
            self.stage, self.stage_left = "ALL_RED", ALL_RED_S
        else:
            nxt = PHASES[(PHASES.index(self.phase) + 1) % len(PHASES)]
            self._begin_green(nxt, self.phase, now)

    def light_state(self, link_phases: list[str]) -> str:
        """SUMO red/yellow/green string for links ordered as `link_phases` (each link's phase)."""
        out = []
        for p in link_phases:
            if p != self.phase or self.stage == "ALL_RED":
                out.append("r")
            else:
                out.append("G" if self.stage == "GREEN" else "y")
        return "".join(out)


class SumoSignalService:
    """Runs the SUMO junction in real time (1 simulation second per wall-clock second) on a background thread."""

    def __init__(self, sumocfg: str, intersection_id: str, tls_id: str = "C", on_change=None, plan=None,
                 limits: GreenLimits | None = None, realtime: bool = True):
        self.sumocfg = sumocfg
        self.tls_id = tls_id
        self.realtime = realtime
        self.clock = JunctionClock(intersection_id, plan, limits, on_change)
        self.vehicles = 0
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def set_limits(self, limits: GreenLimits) -> None:
        self.clock.limits = limits   # takes effect from the next green

    @staticmethod
    def link_phases(traci, tls_id: str) -> list[str]:
        """Phase of each controlled link, from the incoming edge id (N_in -> NS, E_in -> EW)."""
        return [APPROACH_PHASE[links[0][0].split("_")[0]] if links else "NS"
                for links in traci.trafficlight.getControlledLinks(tls_id)]

    def run(self, steps: int | None = None) -> None:
        import os

        import sumo
        import traci

        binary = os.path.join(sumo.SUMO_HOME, "bin", "sumo")
        traci.start([binary, "-c", self.sumocfg, "--no-step-log", "true"])
        try:
            phases = self.link_phases(traci, self.tls_id)
            sim_start = time.time()
            self.clock.start(sim_start)
            step = 0
            while not self._stop.is_set() and (steps is None or step < steps):
                traci.trafficlight.setRedYellowGreenState(self.tls_id, self.clock.light_state(phases))
                traci.simulationStep()
                step += 1
                self.vehicles = traci.vehicle.getIDCount()
                if self.realtime:
                    delay = sim_start + step - time.time()
                    if delay > 0:
                        time.sleep(delay)
                self.clock.tick(sim_start + step if not self.realtime else time.time())
        finally:
            traci.close()

    def start(self) -> "SumoSignalService":
        self._thread = threading.Thread(target=self.run, name="sumo-signals", daemon=True)
        self._thread.start()
        return self

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=10)

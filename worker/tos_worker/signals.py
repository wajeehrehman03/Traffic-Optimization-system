"""Signal service (S3-3, SC-01): drives traffic lights in SUMO through TraCI and reports every change.

Two phases per junction: NS and EW. Each change runs the safe clearance - 3 s yellow, then 2 s all-red - before the
next green; clearance is never skipped. Green times come from a plan (see `controller.py`): the fixed-time plan
(source FIXED_FALLBACK) or the adaptive controller of Algorithm 6 (source ADAPTIVE), always within the junction's
minimum and maximum green (SC-03).

Reported events: PHASE_CHANGE at every green start (audited in signalEvents), EXTEND when the adaptive controller
lengthens the current green (updates the live countdown only) and MODE_CHANGE when a manual override starts or is
released on the current green (audited, DM-03). The dashboard derives GREEN -> YELLOW -> RED from these,
so there is no Firestore write per stage.
"""
from __future__ import annotations

import queue
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone

from .controller import FixedTimePlan

PHASES = ("NS", "EW")
YELLOW_S = 3
ALL_RED_S = 2
DEFAULT_GREEN_S = 30
EMERGENCY_HOLD_MAX_S = 90      # Algorithm 7: a corridor junction is released after at most 90 s
APPROACH_PHASE = {"N": "NS", "S": "NS", "E": "EW", "W": "EW"}
DETECTION_ZONE_M = 60          # camera view of an approach near the stop line
METRES_PER_VEHICLE = 7.5


def iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


@dataclass
class GreenLimits:
    min_green_s: int = 10
    max_green_s: int = 60

    def clamp(self, seconds: float) -> int:
        return int(min(self.max_green_s, max(self.min_green_s, round(seconds))))


class JunctionClock:
    """Phase/stage state machine in simulation seconds, independent of SUMO so it can be tested directly."""

    def __init__(self, intersection_id: str, plan=None, limits: GreenLimits | None = None, on_change=None):
        self.intersection_id = intersection_id
        self.plan = plan or FixedTimePlan(DEFAULT_GREEN_S)
        self.limits = limits or GreenLimits()
        self.on_change = on_change or (lambda event: None)
        self.phase = PHASES[0]
        self.stage = "GREEN"
        self.elapsed = 0            # seconds in the current stage
        self.allocated = 0          # allocated green of the current phase
        self.green_started = 0.0
        self.seq = 0
        self.changes = 0
        self.greens: list[tuple[str, int]] = []   # (phase, actual green seconds) - for TID15 checks
        self.override: dict | None = None         # active hold: manual override (DM-03) or green corridor (EV-01)

    def start(self, now: float, measures=None) -> None:
        self._begin_green(PHASES[0], None, now, measures)

    def _emit(self, **event) -> None:
        self.seq += 1
        self.on_change({"intersectionId": self.intersection_id, "seq": self.seq, **event})

    def _begin_green(self, phase: str, old: str | None, now: float, measures) -> None:
        extra = {}
        if self.override:
            phase = self.override["phase"]
            until = self.override["release_at"]
            green = max(1, round(until - now)) if until is not None else EMERGENCY_HOLD_MAX_S
            source, reason = self.override["source"], self.override["reason"]
            extra = {"actorUid": self.override["actor"], "commandId": self.override["command_id"]}
        else:
            green, source, reason = self.plan.start_green(phase, self.limits, measures)
        self.phase, self.stage, self.elapsed, self.allocated, self.green_started = phase, "GREEN", 0, green, now
        self.changes += 1
        self._emit(type="PHASE_CHANGE", ts=iso(now), oldPhase=old or "NONE", newPhase=phase, source=source,
                   reason=reason, greenSec=green, yellowSec=YELLOW_S, allRedSec=ALL_RED_S, **extra)

    def _mode_change(self, now: float, source: str, reason: str, green: int, **extra) -> None:
        self._emit(type="MODE_CHANGE", ts=iso(self.green_started), at=iso(now), oldPhase=self.phase,
                   newPhase=self.phase, source=source, reason=reason, greenSec=green, yellowSec=YELLOW_S,
                   allRedSec=ALL_RED_S, **extra)

    def start_hold(self, phase: str, now: float, source: str, reason: str, until: float | None = None,
                   actor: str | None = None, command_id: str | None = None) -> None:
        """Holds `phase` green (until `until`, or until end_hold for corridors). If another phase is green it ends
        through the normal yellow and all-red first - clearance is never skipped. The switch to yellow is left to the
        next tick(): starting yellow here, before this second's tick, shortened the yellow to 2 s (found in TID21)."""
        self.override = {"phase": phase, "release_at": until, "actor": actor, "command_id": command_id,
                         "reason": reason, "source": source}
        if self.stage == "GREEN" and self.phase == phase:
            self.allocated = self.elapsed + (round(until - now) if until is not None else EMERGENCY_HOLD_MAX_S)
            self._mode_change(now, source, reason, self.allocated, actorUid=actor, commandId=command_id)

    def end_hold(self, now: float, reason: str) -> None:
        if self.override:
            self._release(now, reason)

    def apply_command(self, cmd: dict, now: float) -> tuple[str, str]:
        """OVERRIDE: hold the requested phase for the duration (ending the other green through clearance first).
        RELEASE: hand control back to the plan now. Returns (APPLIED | FAILED, detail)."""
        p = cmd.get("payload", {})
        if cmd["type"] == "OVERRIDE":
            if p.get("phase") not in PHASES:
                return "FAILED", "unknown phase"
            if self.override and self.override["source"] == "EMERGENCY":
                return "FAILED", "green corridor active"            # emergency priority wins
            self.start_hold(p["phase"], now, "MANUAL", f"manual override: {p.get('reason', '')}".strip(),
                            until=now + int(p["durationSec"]), actor=cmd.get("createdBy"), command_id=cmd.get("id"))
            return "APPLIED", f"{p['phase']} held for {p['durationSec']} s"
        if cmd["type"] == "RELEASE":
            if not self.override or self.override["source"] != "MANUAL":
                return "FAILED", "no active override"
            self._release(now, "manual override released by operator")
            return "APPLIED", "released"
        return "FAILED", f"unsupported command {cmd['type']}"

    def _release(self, now: float, reason: str) -> None:
        self.override = None
        if self.stage == "GREEN":
            self.allocated = self.elapsed                         # the plan decides from the next second
            self._mode_change(now, getattr(self.plan, "source", "FIXED_FALLBACK"), reason, self.elapsed)

    def tick(self, now: float, measures=None) -> None:
        """Advance one simulation second."""
        self.elapsed += 1
        if self.override and self.override["release_at"] is not None and now >= self.override["release_at"]:
            self._release(now, "manual override timer ended")
        if self.stage == "GREEN" and self.override:
            if self.phase != self.override["phase"]:              # override arrived during this green
                self.greens.append((self.phase, self.elapsed))
                self.stage, self.elapsed = "YELLOW", 0
            return                                                # hold the overridden phase
        if self.stage == "GREEN":
            action, alloc, reason = self.plan.decide(self.phase, self.elapsed, self.allocated, self.limits, measures)
            if action == "switch":
                self.greens.append((self.phase, self.elapsed))
                self.stage, self.elapsed = "YELLOW", 0
            elif action == "extend":
                self.allocated = alloc
                self._emit(type="EXTEND", ts=iso(self.green_started), oldPhase=self.phase, newPhase=self.phase,
                           source=self.plan.source, reason=reason, greenSec=alloc, yellowSec=YELLOW_S,
                           allRedSec=ALL_RED_S)
        elif self.stage == "YELLOW" and self.elapsed >= YELLOW_S:
            self.stage, self.elapsed = "ALL_RED", 0
        elif self.stage == "ALL_RED" and self.elapsed >= ALL_RED_S:
            nxt = PHASES[(PHASES.index(self.phase) + 1) % len(PHASES)]
            self._begin_green(nxt, self.phase, now, measures)

    def light_state(self, link_phases: list[str]) -> str:
        """SUMO red/yellow/green string for links ordered as `link_phases` (each link's phase)."""
        out = []
        for p in link_phases:
            if p != self.phase or self.stage == "ALL_RED":
                out.append("r")
            else:
                out.append("G" if self.stage == "GREEN" else "y")
        return "".join(out)


def approach_phase(edge_id: str) -> str:
    """Phase of an incoming edge: reference junction edges are N_in/E_in..., corridor edges use corridor.edge_phase."""
    head = edge_id.split("_")[0]
    if head in APPROACH_PHASE and edge_id.endswith("_in"):
        return APPROACH_PHASE[head]
    from .corridor import edge_phase

    return edge_phase(edge_id)


def link_phases(traci, tls_id: str) -> list[str]:
    """Phase of each controlled link, from its incoming lane's edge."""
    return [approach_phase(links[0][0].rsplit("_", 1)[0]) if links else "NS"
            for links in traci.trafficlight.getControlledLinks(tls_id)]


def measure(traci, tls_id: str, pcu: dict[str, float] | None = None) -> dict[str, dict]:
    """Per-phase density, queue ratio, longest wait and queued vehicles within DETECTION_ZONE_M of the stop line."""
    pcu = pcu or {}
    capacity = DETECTION_ZONE_M / METRES_PER_VEHICLE
    out = {p: {"D": 0.0, "Q": 0.0, "W": 0.0, "queued": 0} for p in PHASES}
    for lane in dict.fromkeys(traci.trafficlight.getControlledLanes(tls_id)):
        phase = approach_phase(lane.rsplit("_", 1)[0])
        length = traci.lane.getLength(lane)
        weighted, halted, wait = 0.0, 0, 0.0
        for veh in traci.lane.getLastStepVehicleIDs(lane):
            if length - traci.vehicle.getLanePosition(veh) > DETECTION_ZONE_M:
                continue
            weighted += pcu.get(traci.vehicle.getTypeID(veh).split("@")[0], 1.0)
            if traci.vehicle.getSpeed(veh) < 0.1:
                halted += 1
            wait = max(wait, traci.vehicle.getWaitingTime(veh))
        m = out[phase]
        m["D"] = max(m["D"], min(weighted / capacity, 1.0))
        m["Q"] = max(m["Q"], min(halted / capacity, 1.0))
        m["W"] = max(m["W"], wait)
        m["queued"] += halted
    return out


class SumoSignalService:
    """Runs the SUMO junction in real time (1 simulation second per wall-clock second) on a background thread."""

    def __init__(self, sumocfg: str, intersection_id: str, tls_id: str = "C", on_change=None, plan=None,
                 limits: GreenLimits | None = None, realtime: bool = True):
        self.sumocfg = sumocfg
        self.tls_id = tls_id
        self.realtime = realtime
        self.clock = JunctionClock(intersection_id, plan, limits, on_change)
        self.commands: queue.Queue = queue.Queue()   # filled from uplink responses, applied on the simulation thread
        self.on_command_result = lambda result: None
        self.vehicles = 0
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def set_limits(self, limits: GreenLimits) -> None:
        self.clock.limits = limits   # takes effect from the next decision

    def run(self, steps: int | None = None) -> None:
        import os

        import sumo
        import traci

        from .corridor import PCU

        binary = os.path.join(sumo.SUMO_HOME, "bin", "sumo")
        traci.start([binary, "-c", self.sumocfg, "--no-step-log", "true"])
        try:
            phases = link_phases(traci, self.tls_id)
            needs = getattr(self.clock.plan, "needs_measures", False)
            sim_start = time.time()
            self.clock.start(sim_start, measure(traci, self.tls_id, PCU) if needs else None)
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
                now = time.time() if self.realtime else sim_start + step
                while not self.commands.empty():
                    cmd = self.commands.get_nowait()
                    status, detail = self.clock.apply_command(cmd, now)
                    self.on_command_result({"id": cmd["id"], "status": status, "detail": detail})
                self.clock.tick(now, measure(traci, self.tls_id, PCU) if needs else None)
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

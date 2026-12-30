"""Corridor manager (Algorithm 7, S5-3) on the multi-junction SUMO corridor.

`SumoNetworkService` drives every signalised junction of the reference corridor (one `JunctionClock` per junction,
adaptive plan by default) and applies commands from the backend: OVERRIDE/RELEASE per junction (DM-03) and
CORRIDOR/CANCEL for an operator-confirmed emergency route (EV-01).

For a corridor, the emergency vehicle is simulated in SUMO along the confirmed route. Each junction is pre-empted when
the vehicle is within LOOKAHEAD_M along its route: if the required phase is green it is held, otherwise the current
green ends through 3 s yellow and 2 s all-red first. A junction is released when the vehicle has passed it or after
90 s (operator notified), and adaptive control resumes. At most one corridor holds a junction at a time.
Corridor status (ACTIVE when the first junction is pre-empted, RELEASED when the last is released) is reported to the
backend; signal changes carry source EMERGENCY.
"""
from __future__ import annotations

import queue
import threading
import time
from dataclasses import dataclass, field

from .controller import AdaptivePlan
from .corridor import JUNCTIONS, PCU
from .signals import EMERGENCY_HOLD_MAX_S, GreenLimits, JunctionClock, iso, link_phases, measure

LOOKAHEAD_M = 450
MAIN_ROAD = ("W", *JUNCTIONS, "E")
DEFAULT_MAP = {"INT-001": "J1", "INT-002": "J2", "INT-003": "J3", "INT-004": "J4"}


def corridor_edges(tls_route: list[str]) -> list[str] | None:
    """SUMO edges for a route along the main road (consecutive junctions, either direction), including the approach
    into the first junction and the exit after the last. None if the route leaves the main road."""
    idx = [MAIN_ROAD.index(j) for j in tls_route if j in MAIN_ROAD]
    if len(idx) != len(tls_route):
        return None
    step = 1 if len(idx) == 1 or idx[1] > idx[0] else -1
    if any(b - a != step for a, b in zip(idx, idx[1:])):
        return None
    nodes = [MAIN_ROAD[i] for i in range(idx[0] - step, idx[-1] + 2 * step, step)]
    return [f"{a}_{b}" for a, b in zip(nodes, nodes[1:])]


@dataclass
class Corridor:
    event_id: str
    label: str
    route: list[dict]                 # [{intersectionId, phase, tls}]
    vehicle: str
    edges: list[str]
    started: float
    held: dict = field(default_factory=dict)       # tls -> time the hold started
    released: set = field(default_factory=set)
    active_reported: bool = False


class SumoNetworkService:
    def __init__(self, sumocfg: str, junction_map: dict[str, str] | None = None, plan_factory=None,
                 limits: GreenLimits | None = None, realtime: bool = True, on_change=None, on_status=None):
        self.sumocfg = sumocfg
        self.map = dict(junction_map or DEFAULT_MAP)                # intersectionId -> SUMO tls id
        self.tls_to_int = {v: k for k, v in self.map.items()}
        plan_factory = plan_factory or (lambda: AdaptivePlan())
        self.clocks = {tls: JunctionClock(i, plan_factory(), limits or GreenLimits(), on_change or (lambda e: None))
                       for i, tls in self.map.items()}
        self.realtime = realtime
        self.commands: queue.Queue = queue.Queue()
        self.on_command_result = lambda result: None
        self.on_status = on_status or (lambda update: None)   # corridor status for emergencyEvents
        self.corridors: dict[str, Corridor] = {}
        self.metrics: dict[str, dict] = {}                   # event id -> timings (TID21)
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    # ---------------------------------------------------------------- commands
    def _apply(self, conn, cmd: dict, now: float) -> tuple[str, str]:
        t = cmd["type"]
        if t in ("OVERRIDE", "RELEASE"):
            tls = self.map.get(cmd["intersectionId"])
            return self.clocks[tls].apply_command(cmd, now) if tls else ("FAILED", "junction not controlled here")
        if t == "CORRIDOR":
            return self._start_corridor(conn, cmd, now)
        if t == "CANCEL":
            c = self.corridors.pop(cmd["payload"]["eventId"], None)
            if not c:
                return "FAILED", "no such corridor"
            for tls in c.held:
                if tls not in c.released:
                    self.clocks[tls].end_hold(now, "green corridor cancelled by operator")
            return "APPLIED", "corridor cancelled"
        return "FAILED", f"unsupported command {t}"

    def _start_corridor(self, conn, cmd: dict, now: float) -> tuple[str, str]:
        p = cmd["payload"]
        route = [{**r, "tls": self.map.get(r["intersectionId"])} for r in p["route"]]
        if any(r["tls"] is None for r in route):
            return "FAILED", "route includes junctions not in this simulation"
        busy = {tls for c in self.corridors.values() for tls in c.held if tls not in c.released}
        if busy & {r["tls"] for r in route}:
            return "FAILED", "another corridor holds a junction on this route"   # operator decides conflicts
        edges = corridor_edges([r["tls"] for r in route])
        if not edges:
            return "FAILED", "route not drivable in the simulation"
        vid = f"emergency-{p['eventId'][-12:]}"
        if "emergency" not in conn.vehicletype.getIDList():
            conn.vehicletype.copy("DEFAULT_VEHTYPE", "emergency")
            conn.vehicletype.setVehicleClass("emergency", "emergency")
            conn.vehicletype.setColor("emergency", (255, 0, 0, 255))
            conn.vehicletype.setMaxSpeed("emergency", 16.7)
        conn.route.add(f"r-{vid}", edges)
        conn.vehicle.add(vid, f"r-{vid}", typeID="emergency", departSpeed="max")
        self.corridors[p["eventId"]] = Corridor(p["eventId"], p.get("label", "emergency vehicle"), route, vid, edges, now)
        self.metrics[p["eventId"]] = {"commandAt": now, "greenAt": {}, "releasedAt": {}, "timeouts": []}
        return "APPLIED", f"corridor over {len(route)} junctions"

    # ---------------------------------------------------------------- corridor logic (every second)
    def _step_corridors(self, conn, now: float) -> None:
        for eid, c in list(self.corridors.items()):
            present = c.vehicle in conn.vehicle.getIDList()
            route_index = conn.vehicle.getRouteIndex(c.vehicle) if present else len(c.edges)
            for k, r in enumerate(c.route):
                tls = r["tls"]
                if tls in c.released:
                    continue
                passed = route_index > k                    # vehicle is on an edge after junction k
                if tls not in c.held:
                    dist = conn.vehicle.getDrivingDistance(c.vehicle, c.edges[k + 1], 0.0) if present else -1
                    if present and not passed and 0 <= dist <= LOOKAHEAD_M:
                        self.clocks[tls].start_hold(r["phase"], now, "EMERGENCY",
                                                    f"green corridor for {c.label} (event {eid})", command_id=eid)
                        c.held[tls] = now
                        if not c.active_reported:
                            c.active_reported = True
                            self.on_status({"eventId": eid, "status": "ACTIVE", "at": iso(now)})
                    continue
                timed_out = now - c.held[tls] >= EMERGENCY_HOLD_MAX_S
                if passed or not present or timed_out:
                    reason = "emergency vehicle passed" if passed or not present else "corridor hold timed out (90 s)"
                    self.clocks[tls].end_hold(now, reason)
                    c.released.add(tls)
                    self.metrics[eid]["releasedAt"][self.tls_to_int[tls]] = now
                    if timed_out and not passed:
                        self.metrics[eid]["timeouts"].append(self.tls_to_int[tls])
            for tls, clock in self.clocks.items():          # first green of each held junction (time to green)
                if tls in c.held and clock.stage == "GREEN" and clock.override and clock.override["command_id"] == eid:
                    self.metrics[eid]["greenAt"].setdefault(self.tls_to_int[tls], now)
            if len(c.released) == len(c.route):
                self.metrics[eid]["doneAt"] = now
                self.on_status({"eventId": eid, "status": "RELEASED", "at": iso(now),
                                "detail": "timed out at " + ", ".join(self.metrics[eid]["timeouts"]) if self.metrics[eid]["timeouts"] else None})
                del self.corridors[eid]

    # ---------------------------------------------------------------- simulation loop
    def run(self, steps: int | None = None, connection=None) -> None:
        import os

        import sumo
        import traci

        label = f"net-{id(self)}"
        if connection is None:
            traci.start([os.path.join(sumo.SUMO_HOME, "bin", "sumo"), "-c", self.sumocfg, "--no-step-log", "true",
                         "--no-warnings", "true"], label=label)
            conn = traci.getConnection(label)
        else:
            conn = connection
        try:
            phases = {tls: link_phases(conn, tls) for tls in self.clocks}
            start = time.time() if self.realtime else 0.0
            for tls, clock in self.clocks.items():
                clock.start(start, measure(conn, tls, PCU))
            step = 0
            while not self._stop.is_set() and (steps is None or step < steps):
                for tls, clock in self.clocks.items():
                    conn.trafficlight.setRedYellowGreenState(tls, clock.light_state(phases[tls]))
                conn.simulationStep()
                step += 1
                if self.realtime:
                    delay = start + step - time.time()
                    if delay > 0:
                        time.sleep(delay)
                now = time.time() if self.realtime else float(step)
                while not self.commands.empty():
                    cmd = self.commands.get_nowait()
                    status, detail = self._apply(conn, cmd, now)
                    self.on_command_result({"id": cmd["id"], "status": status, "detail": detail})
                self._step_corridors(conn, now)
                for tls, clock in self.clocks.items():
                    clock.tick(now, measure(conn, tls, PCU))
        finally:
            if connection is None:
                conn.close()

    def start(self) -> "SumoNetworkService":
        self._thread = threading.Thread(target=self.run, name="sumo-network", daemon=True)
        self._thread.start()
        return self

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=10)

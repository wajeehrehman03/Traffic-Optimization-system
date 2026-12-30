"""SUMO reference corridor (S3-7, Version 6.1 Section 8 evaluation scenario).

Four signalised junctions J1..J4, 300 m apart on an east-west main road, one lane per approach, 250 m feeder roads
at both ends and on every side street. Demand at 100%: 620 veh/h eastbound and 560 veh/h westbound on the main road,
120-140 veh/h on each side street. Vehicle mix: 50% car, 28% motorcycle, 12% auto rickshaw, 5% bus, 5% truck.
Arrivals are random (exponential headways), so each seed gives a different realisation of the same demand.

    python -m tos_worker.corridor build          # writes sim/corridor/*.nod/edg.xml and corridor.net.xml
"""
from __future__ import annotations

import argparse
import os
import subprocess
from pathlib import Path

SIM_DIR = Path(__file__).resolve().parents[2] / "sim" / "corridor"
JUNCTIONS = ("J1", "J2", "J3", "J4")
SPACING_M = 300
FEEDER_M = 250
SPEED_MS = 13.89            # 50 km/h
MAIN_DEMAND = {"EB": 620, "WB": 560}
SIDE_DEMAND = {"J1": (120, 130), "J2": (140, 120), "J3": (130, 140), "J4": (120, 125)}   # (southbound, northbound)

VEHICLE_MIX = (   # id, probability, length m, max speed m/s, vClass, PCU weight (Algorithm 5)
    ("car", 0.50, 4.5, 13.89, "passenger", 1.0),
    ("motorcycle", 0.28, 2.2, 13.89, "motorcycle", 0.5),
    ("autoRickshaw", 0.12, 2.8, 11.0, "passenger", 0.8),
    ("bus", 0.05, 12.0, 12.5, "bus", 2.5),
    ("truck", 0.05, 10.0, 12.5, "truck", 2.5),
)
PCU = {v[0]: v[5] for v in VEHICLE_MIX}


def node_xml() -> str:
    xs = {j: i * SPACING_M for i, j in enumerate(JUNCTIONS)}
    rows = ['    <node id="W" x="%d" y="0" type="priority"/>' % -FEEDER_M,
            '    <node id="E" x="%d" y="0" type="priority"/>' % (xs["J4"] + FEEDER_M)]
    for j, x in xs.items():
        rows += [f'    <node id="{j}" x="{x}" y="0" type="traffic_light"/>',
                 f'    <node id="N{j[1]}" x="{x}" y="{FEEDER_M}" type="priority"/>',
                 f'    <node id="S{j[1]}" x="{x}" y="{-FEEDER_M}" type="priority"/>']
    return '<?xml version="1.0" encoding="UTF-8"?>\n<nodes>\n' + "\n".join(rows) + "\n</nodes>\n"


def edge_xml() -> str:
    main = ["W", *JUNCTIONS, "E"]
    pairs = list(zip(main, main[1:])) + [(b, a) for a, b in zip(main, main[1:])]
    for j in JUNCTIONS:
        n, s = f"N{j[1]}", f"S{j[1]}"
        pairs += [(n, j), (j, s), (s, j), (j, n)]
    rows = [f'    <edge id="{a}_{b}" from="{a}" to="{b}" numLanes="1" speed="{SPEED_MS}"/>' for a, b in pairs]
    return '<?xml version="1.0" encoding="UTF-8"?>\n<edges>\n' + "\n".join(rows) + "\n</edges>\n"


def edge_phase(edge_id: str) -> str:
    """Signal phase of an approach edge: main-road edges (between W, J*, E) are EW, side streets NS."""
    a, b = edge_id.split("_")[:2]
    main = {"W", "E", *JUNCTIONS}
    return "EW" if a in main and b in main else "NS"


def routes_xml(demand: float, end_s: int) -> str:
    """Routes for `demand` (0..1 of the 100% flows); SUMO's --seed varies the random arrivals."""
    vtypes = "\n".join(
        f'        <vType id="{vid}" probability="{p}" length="{length}" maxSpeed="{vmax}" vClass="{vclass}" '
        f'sigma="0.5"/>' for vid, p, length, vmax, vclass, _ in VEHICLE_MIX)
    flows = []

    def flow(fid, route, vph):
        rate = vph * demand / 3600.0
        if rate > 0:
            flows.append(f'    <flow id="{fid}" type="mix" begin="0" end="{end_s}" period="exp({rate:.6f})" '
                         f'route="{route}" departLane="best" departSpeed="max"/>')

    main = ["W", *JUNCTIONS, "E"]
    eb = " ".join(f"{a}_{b}" for a, b in zip(main, main[1:]))
    wb = " ".join(f"{b}_{a}" for a, b in reversed(list(zip(main, main[1:]))))
    routes = [f'    <route id="EB" edges="{eb}"/>', f'    <route id="WB" edges="{wb}"/>']
    flow("EB", "EB", MAIN_DEMAND["EB"])
    flow("WB", "WB", MAIN_DEMAND["WB"])
    for j, (sb, nb) in SIDE_DEMAND.items():
        n, s = f"N{j[1]}", f"S{j[1]}"
        routes += [f'    <route id="SB{j[1]}" edges="{n}_{j} {j}_{s}"/>', f'    <route id="NB{j[1]}" edges="{s}_{j} {j}_{n}"/>']
        flow(f"SB{j[1]}", f"SB{j[1]}", sb)
        flow(f"NB{j[1]}", f"NB{j[1]}", nb)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<routes>\n    <vTypeDistribution id="mix">\n' + vtypes +
            "\n    </vTypeDistribution>\n" + "\n".join(routes) + "\n" + "\n".join(flows) + "\n</routes>\n")


def sumo_bin(name: str) -> str:
    import sumo

    return os.path.join(sumo.SUMO_HOME, "bin", name)


def build(out: Path = SIM_DIR) -> Path:
    out.mkdir(parents=True, exist_ok=True)
    (out / "corridor.nod.xml").write_text(node_xml(), encoding="utf-8")
    (out / "corridor.edg.xml").write_text(edge_xml(), encoding="utf-8")
    net = out / "corridor.net.xml"
    subprocess.run([sumo_bin("netconvert"), "--node-files", str(out / "corridor.nod.xml"), "--edge-files",
                    str(out / "corridor.edg.xml"), "--output-file", str(net), "--no-turnarounds", "true",
                    "--tls.default-type", "static", "--no-warnings", "true"], check=True, capture_output=True)
    return net


def main(argv=None) -> None:
    p = argparse.ArgumentParser(prog="python -m tos_worker.corridor")
    p.add_argument("cmd", choices=["build"])
    p.parse_args(argv)
    print(f"built {build()}")


if __name__ == "__main__":
    main()


def simulate(plan_factory, demand: float, seed: int, warmup_s: int = 300, duration_s: int = 3600,
             limits=None, work_dir: Path | None = None) -> dict:
    """Runs the corridor with one plan per junction and returns TID15/TID17 metrics for the measured hour.

    Metrics cover vehicles that depart after the warm-up and arrive before the end: mean waiting time (s), mean
    travel time (s), throughput (vehicles/h), fuel (g per vehicle, SUMO HBEFA model), mean queued vehicles at the
    junctions (sampled every second), every green duration, and the longest hold past max green while another phase
    was waiting.
    """
    import tempfile
    import xml.etree.ElementTree as ET

    import traci

    from .signals import GreenLimits, JunctionClock, link_phases, measure

    limits = limits or GreenLimits()
    end = warmup_s + duration_s
    tmp = Path(work_dir or tempfile.mkdtemp(prefix="tos-corridor-"))
    routes, tripinfo = tmp / f"routes_{demand}_{seed}.rou.xml", tmp / f"trips_{demand}_{seed}.xml"
    routes.write_text(routes_xml(demand, end), encoding="utf-8")
    net = SIM_DIR / "corridor.net.xml"
    if not net.exists():
        build()
    label = f"corr-{os.getpid()}-{seed}-{demand}"
    traci.start([sumo_bin("sumo"), "-n", str(net), "-r", str(routes), "--seed", str(seed), "--end", str(end),
                 "--tripinfo-output", str(tripinfo), "--device.emissions.probability", "1", "--no-step-log", "true",
                 "--no-warnings", "true", "--time-to-teleport", "300"], label=label)
    conn = traci.getConnection(label)
    clocks, phases = {}, {}
    hold_run = {j: 0 for j in JUNCTIONS}      # consecutive seconds held past max green while another phase waits
    max_hold = 0
    queue_samples = []
    try:
        for j in JUNCTIONS:
            plan = plan_factory(j)
            clocks[j] = JunctionClock(j, plan, limits)
            phases[j] = link_phases(conn, j)
            clocks[j].start(0, measure(conn, j, PCU) if plan.needs_measures else None)
        for step in range(1, end + 1):
            for j in JUNCTIONS:
                conn.trafficlight.setRedYellowGreenState(j, clocks[j].light_state(phases[j]))
            conn.simulationStep()
            queued = 0
            for j in JUNCTIONS:
                needs = clocks[j].plan.needs_measures
                m = measure(conn, j, PCU) if (needs or step > warmup_s) else None
                if m and step > warmup_s:
                    queued += sum(v["queued"] for v in m.values())
                    c = clocks[j]
                    other = [p for p in m if p != c.phase][0]
                    if c.stage == "GREEN" and c.elapsed >= limits.max_green_s and m[other]["D"] > 0:
                        hold_run[j] += 1
                        max_hold = max(max_hold, hold_run[j])
                    else:
                        hold_run[j] = 0
                clocks[j].tick(step, m if needs else None)
            if step > warmup_s:
                queue_samples.append(queued)
    finally:
        conn.close()

    trips = [t for t in ET.parse(tripinfo).getroot().iter("tripinfo") if float(t.get("depart")) >= warmup_s]
    n = len(trips) or 1
    fuel = [float(e.get("fuel_abs", 0)) for t in trips for e in t.iter("emissions")]
    greens = [(j, p, g) for j, c in clocks.items() for p, g in c.greens]
    return {
        "demand": demand, "seed": seed, "vehicles": len(trips),
        "meanWaitS": round(sum(float(t.get("waitingTime")) for t in trips) / n, 2),
        "meanTravelS": round(sum(float(t.get("duration")) for t in trips) / n, 2),
        "throughputVph": round(len(trips) * 3600 / duration_s, 1),
        "fuelGPerVeh": round(sum(fuel) / 1000 / n, 2) if fuel else None,   # SUMO reports mg
        "meanQueued": round(sum(queue_samples) / max(len(queue_samples), 1), 2),
        "greens": greens,
        "minGreenS": min((g for *_, g in greens), default=None),
        # TID15: longest time a green was held past max green while another phase waited (1 s = one control step)
        "maxConflictHoldS": max_hold,
    }

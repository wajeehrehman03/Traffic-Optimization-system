"""Anomaly detection on the SUMO reference corridor (S5-8 calibration, TID23 evaluation: 50 injected incidents).

Each signalised junction gets an AnomalyDetector fed every second with SUMO measurements of its approach lanes
(60 m detection zone, like a camera view): density, queue, mean speed, whether the lane had green, and breakdown
inputs (time stopped, distance to the stop line, gap to the vehicle ahead, all in metres). Junctions run the adaptive
controller. Incidents can be injected:
  breakdown  a vehicle stops > 80 m before the stop line for `duration` s
  surge      extra vehicles enter one approach for `duration` s (about one every 2 s)
  dropout    a junction's camera delivers no frames for `duration` s

    python -m tos_worker.anomaly_sim calibrate --demands 0.5 0.65 0.8 --seeds 1-5 --out calibration.json
    python -m tos_worker.anomaly_sim evaluate --demands 0.5 0.8 --seeds 1-5 --duration 7200 --out evaluation.json
"""
from __future__ import annotations

import argparse
import json
import random
import statistics
import tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .anomaly import AnomalyDetector, Z_THRESHOLD
from .controller import AdaptivePlan
from .corridor import JUNCTIONS, PCU, SIM_DIR, build, routes_xml, sumo_bin
from .signals import DETECTION_ZONE_M, METRES_PER_VEHICLE, GreenLimits, JunctionClock, approach_phase, link_phases, measure

CAPACITY = DETECTION_ZONE_M / METRES_PER_VEHICLE
ONE_VEHICLE = 1 / CAPACITY                         # density of one car in the 60 m zone (0.125)
MAD_FLOORS = (0.02, round(ONE_VEHICLE / 2, 4), ONE_VEHICLE)
Z_GRID = (2.5, 3.0, 3.5, 4.0, 4.5, 5.0)


def approach_lanes(conn, tls: str) -> list[str]:
    return list(dict.fromkeys(conn.trafficlight.getControlledLanes(tls)))


def lane_sample(conn, lane: str) -> dict:
    length = conn.lane.getLength(lane)
    weighted, halted, speeds = 0.0, 0, []
    for v in conn.lane.getLastStepVehicleIDs(lane):
        if length - conn.vehicle.getLanePosition(v) > DETECTION_ZONE_M:
            continue
        weighted += PCU.get(conn.vehicle.getTypeID(v).split("@")[0], 1.0)
        s = conn.vehicle.getSpeed(v)
        speeds.append(s)
        halted += s < 0.1
    return {"density": min(weighted / CAPACITY, 1.0), "queue": halted,
            "speed": sum(speeds) / len(speeds) if speeds else None}


def lane_tracks(conn, lane: str) -> list[dict]:
    """Breakdown inputs for every stopped vehicle on the lane (whole approach, metres)."""
    length = conn.lane.getLength(lane)
    out = []
    for v in conn.lane.getLastStepVehicleIDs(lane):
        stopped = conn.vehicle.getWaitingTime(v)
        if stopped < 1:
            continue
        leader = conn.vehicle.getLeader(v, 200)
        out.append({"laneId": lane, "stationaryS": stopped, "toStopLine": length - conn.vehicle.getLanePosition(v),
                    "gapAhead": leader[1] if leader else float("inf"), "metric": True})
    return out


def run(demand: float, seed: int, duration_s: int = 3600, warmup_s: int = 600, incidents: list[dict] | None = None,
        z_threshold: float = Z_THRESHOLD, record_windows: bool = False, phase_aware: bool = False) -> dict:
    """One corridor run with anomaly detection. Returns alerts (and per-lane window densities if requested)."""
    import traci

    incidents = sorted(incidents or [], key=lambda i: i["start"])
    end = warmup_s + duration_s
    tmp = Path(tempfile.mkdtemp(prefix="tos-anomaly-"))
    routes = tmp / "routes.rou.xml"
    routes.write_text(routes_xml(demand, end), encoding="utf-8")
    net = SIM_DIR / "corridor.net.xml"
    if not net.exists():
        build()
    label = f"anom-{seed}-{demand}-{random.random()}"
    traci.start([sumo_bin("sumo"), "-n", str(net), "-r", str(routes), "--seed", str(seed), "--end", str(end),
                 "--no-step-log", "true", "--no-warnings", "true", "--time-to-teleport", "-1"], label=label)
    conn = traci.getConnection(label)
    rng = random.Random(seed)
    alerts, windows, log = [], {}, []
    try:
        clocks = {j: JunctionClock(j, AdaptivePlan(), GreenLimits()) for j in JUNCTIONS}
        phases = {j: link_phases(conn, j) for j in JUNCTIONS}
        lanes = {j: approach_lanes(conn, j) for j in JUNCTIONS}
        lane_phase = {l: approach_phase(l.rsplit("_", 1)[0]) for j in JUNCTIONS for l in lanes[j]}
        detectors = {j: AnomalyDetector(j, f"SIM-{j}", {l: {"capacity": CAPACITY} for l in lanes[j]}, z_threshold, phase_aware)
                     for j in JUNCTIONS}
        for j in JUNCTIONS:
            clocks[j].start(0, measure(conn, j, PCU))
        pending, active = list(incidents), []
        for t in range(1, end + 1):
            for j in JUNCTIONS:
                conn.trafficlight.setRedYellowGreenState(j, clocks[j].light_state(phases[j]))
            conn.simulationStep()
            retry = []
            while pending and pending[0]["start"] <= t:
                inc = pending.pop(0)
                started = _start_incident(conn, inc, rng, t)
                if started:
                    active.append(started)
                    log.append(started)
                elif inc.get("tries", 0) < 60:              # no suitable vehicle yet: try again next second
                    retry.append({**inc, "start": t + 1, "tries": inc.get("tries", 0) + 1})
            if retry:
                pending = sorted(pending + retry, key=lambda i: i["start"])
            for inc in list(active):
                if t >= inc["start"] + inc["duration"]:
                    _end_incident(conn, inc)
                    active.remove(inc)
                elif inc["type"] == "surge" and t % 2 == 0:
                    _surge_vehicle(conn, inc, t)
            dropped = {inc["junction"] for inc in active if inc["type"] == "dropout"}
            for j in JUNCTIONS:
                clocks[j].tick(t, measure(conn, j, PCU))
                d = detectors[j]
                frame = j not in dropped
                for l in lanes[j]:
                    s = lane_sample(conn, l) if frame else {"density": 0.0, "queue": 0, "speed": None}
                    green = clocks[j].stage == "GREEN" and clocks[j].phase == lane_phase[l]
                    d.add(l, s["density"], s["queue"], s["speed"], frame, green)
                    if record_windows and frame:
                        windows.setdefault(l, []).append((s["density"], green))
                tracks = [x for l in lanes[j] for x in lane_tracks(conn, l)] if frame else None
                for a in d.tick(float(t), tracks):
                    alerts.append({"junction": j, "lane": a.lane_id, "type": a.type, "rule": a.rule, "severity": a.severity,
                                   "at": a.detected_at, "key": a.key})
    finally:
        conn.close()
    out = {"demand": demand, "seed": seed, "warmup": warmup_s, "duration": duration_s, "alerts": alerts, "incidents": log,
           "lanes": sum(len(v) for v in lanes.values())}
    if record_windows:
        out["seconds"] = windows
    return out


def _start_incident(conn, inc: dict, rng: random.Random, t: int) -> dict | None:
    inc = dict(inc)
    if inc["type"] == "breakdown":
        candidates = [(v, l) for l in approach_lanes(conn, inc["junction"]) for v in conn.lane.getLastStepVehicleIDs(l)
                      if conn.lane.getLength(l) - conn.vehicle.getLanePosition(v) > 80 and conn.vehicle.getSpeed(v) > 3]
        if not candidates:
            return None
        vid, lane = rng.choice(candidates)
        conn.vehicle.setSpeed(vid, 0)
        inc.update(vehicle=vid, lane=lane, start=t)
    elif inc["type"] == "surge":
        lanes = [l for l in approach_lanes(conn, inc["junction"]) if approach_phase(l.rsplit("_", 1)[0]) == "NS"]
        inc.update(lane=rng.choice(lanes), start=t, added=0)
    else:
        inc.update(start=t, lane=None)
    return inc


def _surge_vehicle(conn, inc: dict, t: int) -> None:
    edge = inc["lane"].rsplit("_", 1)[0]
    target = edge.split("_")[1]
    node = edge.split("_")[0]
    exit_node = ("S" if node.startswith("N") else "N") + target[1]
    rid = f"surge-{edge}"
    if rid not in conn.route.getIDList():
        conn.route.add(rid, [edge, f"{target}_{exit_node}"])
    inc["added"] += 1
    conn.vehicle.add(f"surge-{edge}-{t}", rid, typeID="car", departSpeed="max")


def _end_incident(conn, inc: dict) -> None:
    if inc["type"] == "breakdown" and inc["vehicle"] in conn.vehicle.getIDList():
        conn.vehicle.setSpeed(inc["vehicle"], -1)


# ------------------------------------------------------------------------------------------- calibration (S5-8)
def replay(seconds: dict[str, list[tuple]], warmup_s: int, z: float, phase_aware: bool, mad_floor: float) -> int:
    """False CONGESTION alerts when an incident-free run's per-second densities are replayed at threshold z."""
    det = AnomalyDetector("X", None, {l: {"capacity": CAPACITY} for l in seconds}, z, phase_aware, mad_floor)
    n = len(next(iter(seconds.values())))
    count = 0
    for t in range(n):
        for l, series in seconds.items():
            density, green = series[t]
            det.add(l, density, 0, None, True, green)
        count += sum(1 for a in det.tick(float(t + 1)) if a.type == "CONGESTION" and a.rule == "robust_z" and t + 1 > warmup_s)
    return count


def _calibration_run(args):
    demand, seed, duration, warmup = args
    r = run(demand, seed, duration, warmup, record_windows=True)
    return {"demand": demand, "seed": seed, "lanes": r["lanes"], "duration": duration, "warmup": warmup,
            "other_alerts": [a for a in r["alerts"] if a["rule"] != "robust_z" and a["at"] > warmup],
            "false_by_z": {f"{mode}|{floor}|{z}": replay(r["seconds"], warmup, z, mode == "phase", floor)
                           for mode in ("single", "phase") for floor in MAD_FLOORS for z in Z_GRID}}


def calibrate(demands, seeds, duration, warmup, workers) -> dict:
    jobs = [(d, s, duration, warmup) for d in demands for s in seeds]
    with ProcessPoolExecutor(workers) as pool:
        runs = list(pool.map(_calibration_run, jobs))
    lane_hours = sum(r["lanes"] * r["duration"] / 3600 for r in runs)
    table = {z: round(sum(r["false_by_z"][z] for r in runs) / lane_hours, 3) for z in runs[0]["false_by_z"]}
    others = {}
    for r in runs:
        for a in r["other_alerts"]:
            others[a["rule"]] = others.get(a["rule"], 0) + 1
    return {"runs": runs, "laneHours": round(lane_hours, 1), "falseCongestionPerLaneHour": table,
            "otherFalseAlerts": others, "otherFalsePerLaneHour": {k: round(v / lane_hours, 3) for k, v in others.items()}}


# ------------------------------------------------------------------------------------------- evaluation (TID23)
INCIDENT_DURATION_S = {"breakdown": 240, "surge": 300, "dropout": 60}
EXPECTED = {"breakdown": {"BREAKDOWN", "ACCIDENT", "CONGESTION"}, "surge": {"CONGESTION"}, "dropout": {"DATA_QUALITY"}}
PRIMARY_RULE = {"breakdown": "stationary_vehicle", "surge": "robust_z", "dropout": "no_frames"}
MATCH_AFTER_END_S = 130            # alerts this long after an incident ends still belong to it (queues dissolving)


def schedule(seed: int, warmup_s: int, duration_s: int, per_run: int = 5) -> list[dict]:
    """Five incidents per run, evenly spaced after the warm-up, alternating types (2 breakdowns, 2 surges, 1 dropout)."""
    rng = random.Random(1000 + seed)
    kinds = ["breakdown", "surge", "dropout", "breakdown", "surge"][:per_run]
    rng.shuffle(kinds)
    gap = duration_s // per_run
    return [{"type": k, "junction": rng.choice(JUNCTIONS), "start": warmup_s + 300 + i * gap, "duration": INCIDENT_DURATION_S[k]}
            for i, k in enumerate(kinds)]


def match(incidents: list[dict], alerts: list[dict], warmup_s: int) -> dict:
    """Assigns alerts to incidents (same junction, same lane where the incident has one, expected type, inside the
    incident window). Returns per-incident detection and latency per rule, and the unmatched (false) alerts."""
    alerts = [a for a in alerts if a["at"] > warmup_s]
    used, rows = set(), []
    for inc in incidents:
        end = inc["start"] + inc["duration"] + MATCH_AFTER_END_S
        mine = [a for a in alerts if a["junction"] == inc["junction"] and a["type"] in EXPECTED[inc["type"]]
                and inc["start"] <= a["at"] <= end and (inc["type"] == "dropout" or a["lane"] == inc["lane"])]
        used |= {a["key"] for a in mine}
        first = {}
        for a in mine:
            first.setdefault(a["rule"], a["at"] - inc["start"])
        rows.append({"type": inc["type"], "junction": inc["junction"], "lane": inc.get("lane"), "start": inc["start"],
                     "detected": bool(mine), "latency": first, "primaryLatency": first.get(PRIMARY_RULE[inc["type"]])})
    # a dropout must never be reported as congestion on that junction
    dropout_congestion = sum(1 for inc in incidents if inc["type"] == "dropout" for a in alerts
                             if a["junction"] == inc["junction"] and a["type"] == "CONGESTION"
                             and inc["start"] <= a["at"] <= inc["start"] + inc["duration"] + MATCH_AFTER_END_S)
    false = [a for a in alerts if a["key"] not in used]
    return {"incidents": rows, "falseAlerts": false, "matchedAlerts": len(used), "dropoutCongestion": dropout_congestion}


def _evaluation_run(args):
    demand, seed, duration, warmup = args
    r = run(demand, seed, duration, warmup, incidents=schedule(seed, warmup, duration))
    m = match(r["incidents"], r["alerts"], warmup)
    return {"demand": demand, "seed": seed, "lanes": r["lanes"], "duration": duration, "warmup": warmup,
            "injected": len(r["incidents"]), "alerts": r["alerts"], **m}


def summarise(runs: list[dict]) -> dict:
    rows = [i for r in runs for i in r["incidents"]]
    lane_hours = sum(r["lanes"] * r["duration"] / 3600 for r in runs)
    tp = sum(r["matchedAlerts"] for r in runs)
    fp = sum(len(r["falseAlerts"]) for r in runs)
    detected = sum(i["detected"] for i in rows)
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = detected / len(rows) if rows else 0.0
    per_type = {}
    for kind in INCIDENT_DURATION_S:
        mine = [i for i in rows if i["type"] == kind]
        rules = sorted({rule for i in mine for rule in i["latency"]})
        per_type[kind] = {
            "injected": len(mine), "detected": sum(i["detected"] for i in mine),
            "primaryRule": PRIMARY_RULE[kind],
            "primaryWithin30s": sum(1 for i in mine if i["primaryLatency"] is not None and i["primaryLatency"] <= 30),
            "latencyByRule": {rule: _stats([i["latency"][rule] for i in mine if rule in i["latency"]]) for rule in rules}}
    false_by_rule = {}
    for r in runs:
        for a in r["falseAlerts"]:
            false_by_rule[a["rule"]] = false_by_rule.get(a["rule"], 0) + 1
    return {"runs": len(runs), "laneHours": round(lane_hours, 1), "incidents": len(rows), "detected": detected,
            "recall": round(recall, 3), "precision": round(precision, 3),
            "f1": round(2 * precision * recall / (precision + recall), 3) if precision + recall else 0.0,
            "matchedAlerts": tp, "falseAlerts": fp, "falsePerLaneHour": round(fp / lane_hours, 3) if lane_hours else 0.0,
            "falseByRule": false_by_rule, "dropoutReportedAsCongestion": sum(r["dropoutCongestion"] for r in runs),
            "perType": per_type}


def _stats(xs: list[float]) -> dict:
    return {"n": len(xs), "mean": round(statistics.mean(xs), 1), "median": statistics.median(xs), "max": max(xs)} if xs else {"n": 0}


def evaluate(demands, seeds, duration, warmup, workers) -> dict:
    jobs = [(d, s, duration, warmup) for d in demands for s in seeds]
    with ProcessPoolExecutor(workers) as pool:
        runs = list(pool.map(_evaluation_run, jobs))
    return {"summary": summarise(runs), "runs": runs}


def main(argv=None) -> None:
    p = argparse.ArgumentParser(prog="python -m tos_worker.anomaly_sim")
    p.add_argument("cmd", choices=["calibrate", "evaluate"])
    p.add_argument("--demands", nargs="+", type=float, default=[0.5, 0.65, 0.8])
    p.add_argument("--seeds", default="1-5")
    p.add_argument("--duration", type=int, default=3600)
    p.add_argument("--warmup", type=int, default=600)
    p.add_argument("--workers", type=int, default=6)
    p.add_argument("--out")
    a = p.parse_args(argv)
    lo, _, hi = a.seeds.partition("-")
    seeds = list(range(int(lo), int(hi or lo) + 1))
    if a.cmd == "evaluate":
        res = evaluate(a.demands, seeds, a.duration, a.warmup, a.workers)
        if a.out:
            Path(a.out).write_text(json.dumps(res, indent=1), encoding="utf-8")
        print(json.dumps(res["summary"], indent=1))
        return
    res = calibrate(a.demands, seeds, a.duration, a.warmup, a.workers)
    if a.out:
        Path(a.out).write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(f"lane-hours {res['laneHours']}; false CONGESTION alerts per lane-hour by z:", res["falseCongestionPerLaneHour"])
    print("other false alerts (breakdown / queue growth / low speed):", res["otherFalseAlerts"], res["otherFalsePerLaneHour"])


if __name__ == "__main__":
    main()

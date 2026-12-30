"""TID21 steps 3-5 on the SUMO reference corridor: confirmed route -> CORRIDOR command -> green, and emergency trip
times with and without priority.

Each trial sends one emergency vehicle along the whole main road (W->E or E->W) at a different time of the
simulation. The same vehicle is driven twice: once with the operator-confirmed corridor (Algorithm 7) and once as an
ordinary vehicle under adaptive control. Recorded per trial: trip time both ways, time from the command to the first
green at each junction, junctions released on time-out, and whether every emergency phase change kept the 3 s yellow
and 2 s all-red clearance.

    python -m tos_worker.ev01_eval --trials 10 --out ev01-corridor.json
"""
from __future__ import annotations

import argparse
import json
import statistics
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .corridor_service import SumoNetworkService, corridor_edges
from .signals import ALL_RED_S, YELLOW_S

CFG = str(Path(__file__).resolve().parents[2] / "sim" / "corridor" / "corridor.sumocfg")
EAST = [f"INT-00{i}" for i in (1, 2, 3, 4)]


def trial(start_step: int, eastbound: bool, priority: bool) -> dict:
    ids = EAST if eastbound else EAST[::-1]
    route = [{"intersectionId": i, "phase": "EW"} for i in ids]
    eid = f"tid21-{start_step}-{'e' if eastbound else 'w'}"
    events, out, stages = [], {"depart": None, "arrive": None}, {}
    svc = SumoNetworkService(CFG, realtime=False, on_change=events.append)
    vid = f"emergency-{eid[-12:]}"
    orig, n = svc._step_corridors, {"s": 0}

    def step(conn, now):
        n["s"] += 1
        if n["s"] == start_step:
            if priority:
                svc.commands.put({"id": "c1", "type": "CORRIDOR", "intersectionId": ids[0],
                                  "payload": {"eventId": eid, "label": "ambulance", "route": route}})
            else:                                           # same vehicle and path, no pre-emption
                edges = corridor_edges([svc.map[i] for i in ids])
                conn.vehicletype.copy("DEFAULT_VEHTYPE", "emergency")
                conn.vehicletype.setVehicleClass("emergency", "emergency")
                conn.vehicletype.setMaxSpeed("emergency", 16.7)
                conn.route.add(f"r-{vid}", edges)
                conn.vehicle.add(vid, f"r-{vid}", typeID="emergency", departSpeed="max")
        for tls, clock in svc.clocks.items():
            stages.setdefault(tls, []).append((clock.stage, clock.phase))
        if vid in conn.simulation.getDepartedIDList():
            out["depart"] = now
        if vid in conn.simulation.getArrivedIDList():
            out["arrive"] = now
        orig(conn, now)

    svc._step_corridors = step
    svc.run(steps=start_step + 400)
    res = {"startStep": start_step, "eastbound": eastbound, "priority": priority,
           "tripS": out["arrive"] - out["depart"] if out["arrive"] and out["depart"] else None}
    if priority:
        m = svc.metrics.get(eid, {})
        res.update(timeToGreenS={k: v - m["commandAt"] for k, v in m.get("greenAt", {}).items()},
                   timeouts=m.get("timeouts", []), clearanceOk=all(clearance_ok(x) for x in stages.values()),
                   emergencyChanges=sum(1 for e in events if e.get("source") == "EMERGENCY"))
    return res


def clearance_ok(stages: list[tuple[str, str]]) -> bool:
    """A junction's per-second (stage, phase) history: a new green phase only after >= 3 s yellow and >= 2 s all-red."""
    yellow = red = 0
    last_green = None
    for stage, phase in stages:
        if stage == "GREEN":
            if last_green is not None and phase != last_green and (yellow < YELLOW_S or red < ALL_RED_S):
                return False
            last_green, yellow, red = phase, 0, 0
        elif stage == "YELLOW":
            yellow += 1
        else:
            red += 1
    return True


def _job(args):
    return trial(*args)


def evaluate(trials: int, workers: int) -> dict:
    plan = [(300 + 240 * k, k % 2 == 0) for k in range(trials)]
    jobs = [(s, e, p) for s, e in plan for p in (True, False)]
    with ProcessPoolExecutor(workers) as pool:
        rows = list(pool.map(_job, jobs))
    pairs = []
    for s, e in plan:
        w = next(r for r in rows if r["startStep"] == s and r["priority"])
        wo = next(r for r in rows if r["startStep"] == s and not r["priority"])
        pairs.append({"startStep": s, "direction": "W->E" if e else "E->W", "withS": w["tripS"], "withoutS": wo["tripS"],
                      "timeToGreenS": w["timeToGreenS"], "timeouts": w["timeouts"], "clearanceOk": w["clearanceOk"]})
    done = [p for p in pairs if p["withS"] and p["withoutS"]]
    first_green = [p["timeToGreenS"][min(p["timeToGreenS"], key=p["timeToGreenS"].get)] for p in pairs if p["timeToGreenS"]]
    summary = {"trials": trials, "completed": len(done),
               "meanWithS": round(statistics.mean(p["withS"] for p in done), 1),
               "meanWithoutS": round(statistics.mean(p["withoutS"] for p in done), 1),
               "meanReductionPct": round(100 * (1 - sum(p["withS"] for p in done) / sum(p["withoutS"] for p in done)), 1),
               "firstGreenAfterCommandS": {"mean": round(statistics.mean(first_green), 1), "max": max(first_green)},
               "timeouts": sum(len(p["timeouts"]) for p in pairs), "clearanceOk": all(p["clearanceOk"] for p in pairs)}
    return {"summary": summary, "pairs": pairs}


def main(argv=None) -> None:
    p = argparse.ArgumentParser(prog="python -m tos_worker.ev01_eval")
    p.add_argument("--trials", type=int, default=10)
    p.add_argument("--workers", type=int, default=6)
    p.add_argument("--out")
    a = p.parse_args(argv)
    res = evaluate(a.trials, a.workers)
    if a.out:
        Path(a.out).write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps(res["summary"], indent=1))


if __name__ == "__main__":
    main()

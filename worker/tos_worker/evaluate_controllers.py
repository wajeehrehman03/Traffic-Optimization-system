"""Controller comparison on the SUMO reference corridor (S4-3 baselines, TID15 and TID17).

Baselines (Version 6.1, Section 8): the existing 90 s equal-split fixed-time plan and a Webster-optimised fixed-time
plan; compared with the adaptive controller (Algorithm 6). Each configuration runs at the given demand levels and
seeds with a warm-up and a measured period; results are reported as mean +/- standard deviation.

    python -m tos_worker.evaluate_controllers --demands 0.5 0.65 0.8 --seeds 1-10 --out ../docs/results/sc01-runs.json
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .controller import AdaptivePlan, SplitPlan
from .corridor import JUNCTIONS, MAIN_DEMAND, PCU, SIDE_DEMAND, VEHICLE_MIX, simulate
from .signals import ALL_RED_S, YELLOW_S

SATURATION_PCU_PER_H = 1800          # per lane
LOST_TIME_S = 2 * (YELLOW_S + ALL_RED_S)
WEBSTER_CYCLE_BOUNDS = (40, 120)
FIXED_CYCLE_S = 90
TID17_TARGET = 0.30                  # mean waiting time at least 30% lower than the existing fixed-time plan


def mean_pcu() -> float:
    return sum(p * PCU[v] for v, p, *_ in VEHICLE_MIX)


def fixed_90_plan(_junction: str) -> SplitPlan:
    green = (FIXED_CYCLE_S - LOST_TIME_S) // 2   # 40 s each
    return SplitPlan({"NS": green, "EW": green}, reason="existing 90 s equal-split fixed plan")


def webster_greens(junction: str, demand: float) -> dict[str, int]:
    """Webster (1958): C0 = (1.5 L + 5) / (1 - Y); green split in proportion to the critical flow ratios."""
    k = mean_pcu() * demand / SATURATION_PCU_PER_H
    y = {"EW": max(MAIN_DEMAND.values()) * k, "NS": max(SIDE_DEMAND[junction]) * k}
    total = sum(y.values())
    cycle = (1.5 * LOST_TIME_S + 5) / (1 - total)
    cycle = min(max(cycle, WEBSTER_CYCLE_BOUNDS[0]), WEBSTER_CYCLE_BOUNDS[1])
    effective = cycle - LOST_TIME_S
    return {p: max(10, round(effective * y[p] / total)) for p in y}


def plan_factory(controller: str, demand: float):
    if controller == "fixed90":
        return fixed_90_plan
    if controller == "webster":
        return lambda j: SplitPlan(webster_greens(j, demand), reason="Webster-optimised fixed plan")
    if controller == "adaptive":
        return lambda j: AdaptivePlan()
    raise ValueError(controller)


def run_one(args: tuple) -> dict:
    controller, demand, seed, warmup, duration = args
    t0 = time.time()
    r = simulate(plan_factory(controller, demand), demand, seed, warmup, duration)
    greens = r.pop("greens")
    return {**r, "controller": controller, "greensCount": len(greens),
            "greensUnder10": sum(1 for *_, g in greens if g < 10), "wallS": round(time.time() - t0, 1)}


def summarise(runs: list[dict]) -> dict:
    out = {}
    for c in sorted({r["controller"] for r in runs}):
        for d in sorted({r["demand"] for r in runs}):
            rs = [r for r in runs if r["controller"] == c and r["demand"] == d]
            if not rs:
                continue
            agg = {}
            for k in ("meanWaitS", "meanTravelS", "meanQueued", "throughputVph", "fuelGPerVeh"):
                vals = [r[k] for r in rs if r[k] is not None]
                agg[k] = [round(statistics.fmean(vals), 2), round(statistics.stdev(vals), 2) if len(vals) > 1 else 0.0]
            agg["runs"] = len(rs)
            agg["greensUnder10"] = sum(r["greensUnder10"] for r in rs)
            agg["maxConflictHoldS"] = max(r["maxConflictHoldS"] for r in rs)
            out[f"{c}@{d}"] = agg
    return out


def reduction(summary: dict, demand: float, baseline: str = "fixed90", controller: str = "adaptive") -> float | None:
    a, b = summary.get(f"{controller}@{demand}"), summary.get(f"{baseline}@{demand}")
    return round(1 - a["meanWaitS"][0] / b["meanWaitS"][0], 3) if a and b and b["meanWaitS"][0] else None


def markdown(summary: dict) -> str:
    rows = ["| Demand | Controller | Mean wait (s) | Travel time (s) | Mean queued veh | Throughput (veh/h) | Fuel (g/veh) |",
            "|---|---|---|---|---|---|---|"]
    names = {"fixed90": "Existing fixed 90 s", "webster": "Webster fixed", "adaptive": "Adaptive (Algorithm 6)"}
    for key, a in sorted(summary.items(), key=lambda kv: (float(kv[0].split("@")[1]), kv[0])):
        c, d = key.split("@")
        f = lambda k: f"{a[k][0]:.1f} ± {a[k][1]:.1f}"
        rows.append(f"| {float(d):.0%} | {names.get(c, c)} | {f('meanWaitS')} | {f('meanTravelS')} | {f('meanQueued')} | "
                    f"{f('throughputVph')} | {f('fuelGPerVeh')} |")
    return "\n".join(rows)


def parse_seeds(text: str) -> list[int]:
    if "-" in text:
        a, b = text.split("-")
        return list(range(int(a), int(b) + 1))
    return [int(s) for s in text.split(",")]


def main(argv=None) -> None:
    p = argparse.ArgumentParser(prog="python -m tos_worker.evaluate_controllers")
    p.add_argument("--controllers", nargs="+", default=["fixed90", "webster", "adaptive"])
    p.add_argument("--demands", nargs="+", type=float, default=[0.5, 0.65, 0.8])
    p.add_argument("--seeds", default="1-10")
    p.add_argument("--warmup", type=int, default=300)
    p.add_argument("--duration", type=int, default=3600)
    p.add_argument("--workers", type=int, default=6)
    p.add_argument("--out", help="write all runs and the summary as JSON")
    a = p.parse_args(argv)
    sys.stdout.reconfigure(encoding="utf-8")      # tables use the ± sign; Windows consoles default to cp1252
    jobs = [(c, d, s, a.warmup, a.duration) for c in a.controllers for d in a.demands for s in parse_seeds(a.seeds)]
    with ProcessPoolExecutor(max_workers=a.workers) as pool:
        runs = list(pool.map(run_one, jobs))
    summary = summarise(runs)
    if a.out:
        Path(a.out).write_text(json.dumps({"config": vars(a), "summary": summary, "runs": runs}, indent=1), encoding="utf-8")
    print(markdown(summary))
    for d in a.demands:
        r = reduction(summary, d)
        if r is not None:
            print(f"demand {d:.0%}: adaptive mean wait {r:.0%} lower than the existing fixed plan "
                  f"(target >= {TID17_TARGET:.0%}: {'met' if r >= TID17_TARGET else 'not met'})")


if __name__ == "__main__":
    main()

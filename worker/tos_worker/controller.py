"""Signal plans (SC-01, Algorithm 6): the weighted priority-based adaptive controller and the fixed-time plan.

A plan answers two questions for the junction state machine in `signals.py`:
  start_green(phase, limits, measures) -> (green seconds allocated, source, reason)
  decide(phase, elapsed, allocated, limits, measures) -> ("hold" | "switch" | "extend", new allocation, reason)
Clearance (3 s yellow, 2 s all-red) is run by the state machine, so no plan can skip it.

`measures` maps each phase to {"D": density 0-1, "Q": queue ratio 0-1, "W": longest wait in s, "queued": halted
vehicles}; plans that do not need measurements ignore it.
"""
from __future__ import annotations

from dataclasses import dataclass

WAIT_NORMALISER_S = 120.0
EXTENSION_S = 5
SECONDS_PER_QUEUED_VEHICLE = 2.0


@dataclass(frozen=True)
class Weights:
    density: float = 0.40
    queue: float = 0.35
    wait: float = 0.25


def score(m: dict, w: Weights = Weights()) -> float:
    """Score_p = 0.40 x D_p + 0.35 x Q_p + 0.25 x min(W_p / 120 s, 1); every term is in 0..1."""
    return w.density * m["D"] + w.queue * m["Q"] + w.wait * min(m["W"] / WAIT_NORMALISER_S, 1.0)


class FixedTimePlan:
    """Same green for every phase, clamped to the limits (also the fallback when camera input is not valid)."""

    needs_measures = False

    def __init__(self, green_s: int = 30, source: str = "FIXED_FALLBACK",
                 reason: str = "fixed-time plan (adaptive controller not enabled)"):
        self.green_s, self.source, self.reason = green_s, source, reason

    def start_green(self, phase, limits, measures=None):
        return limits.clamp(self.green_s), self.source, self.reason

    def decide(self, phase, elapsed, allocated, limits, measures=None):
        return ("switch", allocated, "allocated green ended") if elapsed >= allocated else ("hold", allocated, "")


class SplitPlan(FixedTimePlan):
    """Fixed-time plan with a different green per phase (e.g. Webster), not clamped by the adaptive limits."""

    def __init__(self, greens: dict[str, int], source: str = "FIXED_FALLBACK", reason: str = "fixed-time split plan"):
        super().__init__(0, source, reason)
        self.greens = greens

    def start_green(self, phase, limits, measures=None):
        return int(self.greens[phase]), self.source, self.reason


class AdaptivePlan:
    """Algorithm 6: weighted priority score with min/max green, gap-out and 5 s extensions."""

    needs_measures = True
    source = "ADAPTIVE"

    def __init__(self, weights: Weights = Weights()):
        self.weights = weights

    def start_green(self, phase, limits, measures):
        queued = measures[phase]["queued"] if measures else 0
        alloc = limits.clamp(limits.min_green_s + SECONDS_PER_QUEUED_VEHICLE * queued)
        return alloc, self.source, f"queue {queued} -> {alloc} s green"

    def decide(self, phase, elapsed, allocated, limits, measures):
        if elapsed < limits.min_green_s:
            return "hold", allocated, ""
        others = [p for p in measures if p != phase]
        best = max(others, key=lambda p: score(measures[p], self.weights))
        demand = measures[best]["D"] > 0
        s_cur, s_best = score(measures[phase], self.weights), score(measures[best], self.weights)
        if elapsed >= limits.max_green_s and demand:
            return "switch", allocated, "max green reached with waiting demand"
        if measures[phase]["D"] == 0 and demand:
            return "switch", allocated, "gap-out: current approach empty"
        if elapsed >= allocated:
            if demand and s_best > s_cur:
                return "switch", allocated, f"higher priority on {best} ({s_best:.2f} > {s_cur:.2f})"
            # Extend in 5 s steps up to max green; beyond it only while no other phase has demand (SC-03).
            new_alloc = elapsed + EXTENSION_S if not demand else min(elapsed + EXTENSION_S, limits.max_green_s)
            if new_alloc > allocated:
                return "extend", new_alloc, "current phase still has the higher priority" if demand else "no conflicting demand"
        return "hold", allocated, ""

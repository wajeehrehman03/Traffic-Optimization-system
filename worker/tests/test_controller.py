import pytest

from tos_worker.controller import AdaptivePlan, FixedTimePlan, SplitPlan, Weights, score
from tos_worker.signals import GreenLimits, JunctionClock

L = GreenLimits(10, 60)


def m(D=0.0, Q=0.0, W=0.0, queued=0):
    return {"D": D, "Q": Q, "W": W, "queued": queued}


def test_score_uses_documented_weights_and_caps_waiting():
    assert score(m(1, 1, 120)) == pytest.approx(1.0)
    assert score(m(0.5, 0.2, 60)) == pytest.approx(0.40 * 0.5 + 0.35 * 0.2 + 0.25 * 0.5)
    assert score(m(0, 0, 600)) == pytest.approx(0.25)
    assert Weights() == Weights(0.40, 0.35, 0.25)


def test_allocation_from_queue_within_limits():
    plan = AdaptivePlan()
    assert plan.start_green("NS", L, {"NS": m(queued=0), "EW": m()})[0] == 10
    assert plan.start_green("NS", L, {"NS": m(queued=7), "EW": m()})[0] == 24      # 10 + 2 x 7
    assert plan.start_green("NS", L, {"NS": m(queued=40), "EW": m()})[0] == 60


def test_never_ends_green_before_min_green():
    assert AdaptivePlan().decide("NS", 9, 10, L, {"NS": m(0), "EW": m(1, 1, 120)})[0] == "hold"


def test_gap_out_when_current_empty_and_other_waiting():
    assert AdaptivePlan().decide("NS", 12, 30, L, {"NS": m(0), "EW": m(0.3)})[0] == "switch"


def test_switch_at_max_green_when_other_phase_waits():
    action, _, reason = AdaptivePlan().decide("NS", 60, 60, L, {"NS": m(1, 1, 5), "EW": m(0.1)})
    assert action == "switch" and "max green" in reason


def test_extends_while_current_phase_has_higher_priority():
    action, alloc, _ = AdaptivePlan().decide("NS", 20, 20, L, {"NS": m(0.8, 0.6, 30), "EW": m(0.2, 0.1, 10)})
    assert (action, alloc) == ("extend", 25)
    action, alloc, _ = AdaptivePlan().decide("NS", 58, 58, L, {"NS": m(0.8, 0.6), "EW": m(0.2)})
    assert (action, alloc) == ("extend", 60)                 # capped at max green while others wait


def test_switches_when_other_phase_scores_higher_after_allocation():
    action, _, reason = AdaptivePlan().decide("NS", 20, 20, L, {"NS": m(0.2), "EW": m(0.9, 0.8, 90)})
    assert action == "switch" and "higher priority" in reason


def test_may_hold_past_max_only_without_conflicting_demand():
    action, alloc, reason = AdaptivePlan().decide("NS", 60, 60, L, {"NS": m(0.5), "EW": m(0)})
    assert (action, alloc, reason) == ("extend", 65, "no conflicting demand")


def test_clock_reports_extensions_and_keeps_clearance():
    events = []
    clock = JunctionClock("J1", AdaptivePlan(), L, on_change=events.append)
    busy = {"NS": m(0.8, 0.6, 20, queued=0), "EW": m(0.2, 0.1, 5)}
    clock.start(0, busy)
    for t in range(1, 16):
        clock.tick(t, busy)
    kinds = [e["type"] for e in events]
    assert kinds[0] == "PHASE_CHANGE" and "EXTEND" in kinds
    ext = next(e for e in events if e["type"] == "EXTEND")
    assert ext["ts"] == events[0]["ts"] and ext["greenSec"] == 15 and ext["source"] == "ADAPTIVE"
    empty_ns = {"NS": m(0), "EW": m(0.5)}
    for t in range(16, 30):
        clock.tick(t, empty_ns)
    assert clock.greens[0][0] == "NS" and clock.phase == "EW"   # gap-out, then yellow + all-red, then EW green


def test_split_plan_uses_its_own_greens():
    assert SplitPlan({"NS": 12, "EW": 33}).start_green("EW", L)[0] == 33
    assert FixedTimePlan(40).start_green("NS", L)[0] == 40

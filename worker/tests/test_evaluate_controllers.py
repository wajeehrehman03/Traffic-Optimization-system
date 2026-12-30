import pytest

from tos_worker.evaluate_controllers import (fixed_90_plan, markdown, mean_pcu, parse_seeds, reduction, summarise,
                                             webster_greens)
from tos_worker.signals import GreenLimits

L = GreenLimits()


def test_existing_plan_is_a_90_s_equal_split():
    plan = fixed_90_plan("J1")
    greens = [plan.start_green(p, L)[0] for p in ("NS", "EW")]
    assert greens == [40, 40] and sum(greens) + 2 * (3 + 2) == 90


def test_mean_pcu_of_the_vehicle_mix():
    assert mean_pcu() == pytest.approx(0.5 * 1 + 0.28 * 0.5 + 0.12 * 0.8 + 0.05 * 2.5 + 0.05 * 2.5)


def test_webster_gives_main_road_more_green_within_the_minimum_cycle():
    # 80%: y_EW = 620 x 0.986 x 0.8 / 1800 = 0.272, y_NS = 140 x 0.986 x 0.8 / 1800 = 0.061;
    # C0 = (1.5 x 10 + 5) / (1 - 0.333) = 30 s -> raised to the 40 s minimum cycle; 30 s effective green split
    # 0.817 / 0.183 -> EW 24 s, NS 6 s -> raised to the 10 s minimum green.
    assert webster_greens("J2", 0.8) == {"EW": 24, "NS": 10}
    low = webster_greens("J2", 0.5)
    assert low["EW"] > low["NS"] >= 10


def test_summary_mean_sd_and_reduction():
    runs = [{"controller": c, "demand": 0.8, "seed": s, "meanWaitS": w, "meanTravelS": 100, "meanQueued": 5,
             "throughputVph": 1400, "fuelGPerVeh": 80, "greensUnder10": 0, "maxConflictHoldS": 1}
            for c, s, w in (("fixed90", 1, 40), ("fixed90", 2, 44), ("adaptive", 1, 10), ("adaptive", 2, 12))]
    s = summarise(runs)
    assert s["fixed90@0.8"]["meanWaitS"] == [42.0, 2.83] and s["adaptive@0.8"]["runs"] == 2
    assert reduction(s, 0.8) == pytest.approx(1 - 11 / 42, abs=1e-3)
    assert "Adaptive (Algorithm 6)" in markdown(s)


def test_parse_seeds():
    assert parse_seeds("1-10") == list(range(1, 11)) and parse_seeds("3,5") == [3, 5]

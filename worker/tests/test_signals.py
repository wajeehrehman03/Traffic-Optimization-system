from tos_worker.signals import ALL_RED_S, YELLOW_S, FixedTimePlan, GreenLimits, JunctionClock


def run_clock(seconds, limits=None, plan=None):
    events = []
    clock = JunctionClock("INT-001", plan, limits, on_change=events.append)
    clock.start(0)
    stages = [(clock.phase, clock.stage)]
    for t in range(1, seconds + 1):
        clock.tick(t)
        stages.append((clock.phase, clock.stage))
    return clock, events, stages


def test_cycle_is_green_then_yellow_then_all_red_before_the_next_green():
    _, events, stages = run_clock(70, plan=FixedTimePlan(30))
    assert stages[29] == ("NS", "GREEN") and stages[30] == ("NS", "YELLOW")
    assert stages[30 + YELLOW_S] == ("NS", "ALL_RED")
    assert stages[30 + YELLOW_S + ALL_RED_S] == ("EW", "GREEN")
    assert [(e["oldPhase"], e["newPhase"]) for e in events] == [("NONE", "NS"), ("NS", "EW"), ("EW", "NS")]
    assert [e["seq"] for e in events] == [1, 2, 3]


def test_clearance_is_never_skipped():
    _, _, stages = run_clock(400, plan=FixedTimePlan(12))
    for (p1, s1), (p2, s2) in zip(stages, stages[1:]):
        if p1 != p2:                      # a phase change happens only after all-red
            assert s1 == "ALL_RED" and s2 == "GREEN"


def test_green_time_respects_min_and_max_green():
    _, events, _ = run_clock(200, limits=GreenLimits(10, 20), plan=FixedTimePlan(45))
    assert {e["greenSec"] for e in events} == {20}
    _, events, _ = run_clock(200, limits=GreenLimits(25, 60), plan=FixedTimePlan(15))
    assert {e["greenSec"] for e in events} == {25}


def test_event_carries_what_the_dashboard_needs_for_the_countdown():
    _, events, _ = run_clock(1)
    e = events[0]
    assert e["source"] == "FIXED_FALLBACK" and e["yellowSec"] == YELLOW_S and e["allRedSec"] == ALL_RED_S
    assert e["ts"].endswith("Z") and e["intersectionId"] == "INT-001"


def test_sumo_light_string_per_link():
    clock, _, _ = run_clock(0, plan=FixedTimePlan(30))
    links = ["NS", "NS", "EW", "EW"]
    assert clock.light_state(links) == "GGrr"
    clock.stage = "YELLOW"
    assert clock.light_state(links) == "yyrr"
    clock.stage = "ALL_RED"
    assert clock.light_state(links) == "rrrr"


def test_hold_against_the_current_green_keeps_the_full_yellow_and_all_red():
    """Regression (TID21): a hold arriving before the second's tick shortened the yellow to 2 s."""
    clock = JunctionClock("INT-001", FixedTimePlan(), GreenLimits())
    clock.start(0)
    stages = []
    for t in range(1, 40):
        if t == 15:
            clock.start_hold("EW", t, "EMERGENCY", "corridor")      # same order as the services: hold, then tick
        clock.tick(t)
        stages.append((clock.stage, clock.phase))
    seq = stages[14:]                                               # stages[i] is the state after tick t = i + 1
    assert seq[:6] == [("YELLOW", "NS")] * 3 + [("ALL_RED", "NS")] * 2 + [("GREEN", "EW")]

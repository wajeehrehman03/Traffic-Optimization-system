"""DM-03: manual override holds the requested phase after a safe clearance and releases on time (TID18 logic)."""
from tos_worker.controller import AdaptivePlan, FixedTimePlan
from tos_worker.signals import ALL_RED_S, YELLOW_S, GreenLimits, JunctionClock

M = {"NS": {"D": 0.5, "Q": 0.3, "W": 10, "queued": 3}, "EW": {"D": 0.5, "Q": 0.3, "W": 10, "queued": 3}}


def clock_with(plan=None):
    events = []
    c = JunctionClock("INT-001", plan or FixedTimePlan(20), GreenLimits(10, 60), on_change=events.append)
    c.start(0, M)
    return c, events


def cmd(type_, phase=None, duration=60, cid="c1"):
    return {"id": cid, "type": type_, "createdBy": "op1", "payload": {"phase": phase, "durationSec": duration, "reason": "test"}}


def test_override_of_the_other_phase_runs_clearance_then_holds_it():
    c, events = clock_with()
    for t in range(1, 5):
        c.tick(t)
    assert c.phase == "NS"
    assert c.apply_command(cmd("OVERRIDE", "EW", 60), 5)[0] == "APPLIED"   # services apply commands, then tick
    stages = []
    for t in range(5, 6 + YELLOW_S + ALL_RED_S):
        c.tick(t)
        stages.append(c.stage)
    assert stages == ["YELLOW"] * YELLOW_S + ["ALL_RED"] * ALL_RED_S + ["GREEN"]   # full clearance, no direct jump
    assert (c.phase, c.stage) == ("EW", "GREEN")
    start = events[-1]
    assert start["source"] == "MANUAL" and start["actorUid"] == "op1" and start["commandId"] == "c1"
    for t in range(11, 60):
        c.tick(t)
    assert (c.phase, c.stage) == ("EW", "GREEN")                    # held well past the 20 s plan green


def test_auto_release_within_one_second_of_the_timer():
    c, events = clock_with()
    c.apply_command(cmd("OVERRIDE", "NS", 100), 3)                  # NS is already green: hold it
    assert events[-1]["type"] == "MODE_CHANGE" and events[-1]["source"] == "MANUAL"
    released_at = None
    for t in range(4, 120):
        c.tick(t)
        if c.override is None and released_at is None:
            released_at = t
    assert released_at == 103                                       # 3 + 100 s
    release = next(e for e in events if e["type"] == "MODE_CHANGE" and e["source"] != "MANUAL")
    assert "timer ended" in release["reason"] and release["source"] == "FIXED_FALLBACK"


def test_operator_release_returns_control_to_the_adaptive_plan():
    c, events = clock_with(AdaptivePlan())
    c.apply_command(cmd("OVERRIDE", "NS", 600), 1)
    for t in range(2, 30):
        c.tick(t, M)
    assert c.apply_command(cmd("RELEASE", cid="c2"), 30) == ("APPLIED", "released")
    assert events[-1]["source"] == "ADAPTIVE" and c.override is None
    assert c.apply_command(cmd("RELEASE", cid="c3"), 31)[0] == "FAILED"


def test_unknown_commands_and_phases_fail_cleanly():
    c, _ = clock_with()
    assert c.apply_command(cmd("OVERRIDE", "XY"), 1)[0] == "FAILED"
    assert c.apply_command({"id": "c9", "type": "DANCE", "payload": {}}, 1)[0] == "FAILED"

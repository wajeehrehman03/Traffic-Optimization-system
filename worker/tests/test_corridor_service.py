"""Algorithm 7 on the SUMO reference corridor: pre-emption within 450 m, safe clearance, release after passing."""
from pathlib import Path

import pytest

from tos_worker.corridor_service import SumoNetworkService, corridor_edges

pytest.importorskip("traci")
pytest.importorskip("sumo")

CFG = str(Path(__file__).resolve().parents[2] / "sim" / "corridor" / "corridor.sumocfg")
ROUTE = [{"intersectionId": f"INT-00{i}", "phase": "EW"} for i in (1, 2, 3, 4)]


def test_corridor_edges_along_the_main_road():
    assert corridor_edges(["J1", "J2", "J3"]) == ["W_J1", "J1_J2", "J2_J3", "J3_J4"]
    assert corridor_edges(["J4", "J3"]) == ["E_J4", "J4_J3", "J3_J2"]
    assert corridor_edges(["J2"]) == ["J1_J2", "J2_J3"]
    assert corridor_edges(["J1", "J3"]) is None            # not consecutive


def run(commands_at: dict[int, list[dict]], steps: int = 330):
    events, status, results = [], [], []
    svc = SumoNetworkService(CFG, realtime=False, on_change=events.append, on_status=status.append)
    svc.on_command_result = results.append
    orig, n = svc._step_corridors, {"s": 0}

    def step(conn, now):
        n["s"] += 1
        for cmd in commands_at.get(n["s"], []):
            svc.commands.put(cmd)
        orig(conn, now)

    svc._step_corridors = step
    svc.run(steps=steps)
    return svc, events, status, results


def corridor(eid="ev1", route=ROUTE, cid="c1"):
    return {"id": cid, "type": "CORRIDOR", "intersectionId": route[0]["intersectionId"],
            "payload": {"eventId": eid, "label": "ambulance", "route": route}}


def test_corridor_pre_empts_each_junction_and_releases_after_the_vehicle_passes():
    svc, events, status, results = run({60: [corridor()]})
    assert results[0]["status"] == "APPLIED"
    assert [s["status"] for s in status] == ["ACTIVE", "RELEASED"]
    m = svc.metrics["ev1"]
    assert set(m["greenAt"]) == {"INT-001", "INT-002", "INT-003", "INT-004"} and m["timeouts"] == []
    # junctions turn green in route order, and each is released after it turned green
    green = [m["greenAt"][f"INT-00{i}"] for i in (1, 2, 3, 4)]
    assert green == sorted(green)
    assert all(m["releasedAt"][k] > m["greenAt"][k] for k in m["greenAt"])
    # time to green at the first junction: command delivery + at most yellow 3 s + all-red 2 s
    assert green[0] - m["commandAt"] <= 1 + 5
    emergency = [e for e in events if e["source"] == "EMERGENCY"]
    assert {e["intersectionId"] for e in emergency} == {"INT-001", "INT-002", "INT-003", "INT-004"}


def test_no_junction_ever_switches_phase_without_clearance():
    svc, events, *_ = run({60: [corridor()]})
    for clock in svc.clocks.values():
        assert clock.stage in ("GREEN", "YELLOW", "ALL_RED")
    changes = [e for e in events if e["type"] == "PHASE_CHANGE" and e["oldPhase"] != "NONE"]
    assert changes and all(e["oldPhase"] != e["newPhase"] for e in changes)   # every phase change is a new green


def test_conflicting_corridor_and_manual_override_are_refused_while_active():
    other = [{"intersectionId": "INT-002", "phase": "EW"}, {"intersectionId": "INT-003", "phase": "EW"}]
    override = {"id": "o1", "type": "OVERRIDE", "intersectionId": "INT-001", "createdBy": "op1",
                "payload": {"phase": "NS", "durationSec": 60, "reason": "test"}}
    _, _, _, results = run({60: [corridor()], 75: [corridor("ev2", other, "c2"), override]}, steps=90)
    by_id = {r["id"]: r for r in results}
    assert by_id["c2"]["status"] == "FAILED" and "another corridor" in by_id["c2"]["detail"]
    assert by_id["o1"]["status"] == "FAILED" and by_id["o1"]["detail"] == "green corridor active"


def test_cancel_releases_held_junctions_immediately():
    cancel = {"id": "x1", "type": "CANCEL", "intersectionId": "INT-001", "payload": {"eventId": "ev1"}}
    svc, _, status, results = run({60: [corridor()], 70: [cancel]}, steps=80)
    assert results[-1] == {"id": "x1", "status": "APPLIED", "detail": "corridor cancelled"}
    assert not svc.corridors and all(c.override is None for c in svc.clocks.values())
    assert [s["status"] for s in status] == ["ACTIVE"]             # API already marked it CANCELLED


def test_routes_outside_the_simulation_are_refused():
    off = [{"intersectionId": "INT-003", "phase": "NS"}, {"intersectionId": "INT-005", "phase": "NS"}]
    _, _, _, results = run({5: [corridor("ev3", off, "c3")]}, steps=10)
    assert results[0]["status"] == "FAILED" and "not in this simulation" in results[0]["detail"]


def test_clearance_check_used_by_tid21():
    from tos_worker.ev01_eval import clearance_ok
    ok = [("GREEN", "NS")] * 3 + [("YELLOW", "NS")] * 3 + [("ALL_RED", "NS")] * 2 + [("GREEN", "EW")]
    assert clearance_ok(ok)
    assert not clearance_ok([("GREEN", "NS"), ("YELLOW", "NS"), ("GREEN", "EW")])

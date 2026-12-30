"""S5-8 calibration replay: false CONGESTION alerts counted from recorded per-second densities."""
from tos_worker.anomaly_sim import CAPACITY, ONE_VEHICLE, match, replay, schedule, summarise


def test_one_vehicle_is_one_over_capacity():
    assert CAPACITY == 8 and ONE_VEHICLE == 0.125


def test_replay_counts_false_alerts_after_warmup_only():
    arrivals = {"A": [(0.25 if t % 600 >= 570 else 0.0, t % 60 < 30) for t in range(3600)]}   # two cars wait now and then
    assert replay(arrivals, 600, 4.0, False, ONE_VEHICLE) == 0       # ordinary arrivals stay below z 4 with the floor
    assert replay(arrivals, 600, 4.0, False, 0.02) > 0               # a tiny floor turns the same traffic into alerts
    assert replay(arrivals, 3600, 4.0, False, 0.02) == 0             # nothing counted inside the warm-up


def test_schedule_has_two_breakdowns_two_surges_one_dropout_after_warmup():
    inc = schedule(3, 600, 7200)
    assert sorted(i["type"] for i in inc) == ["breakdown", "breakdown", "dropout", "surge", "surge"]
    assert all(i["start"] > 600 for i in inc) and schedule(3, 600, 7200) == inc     # deterministic per seed


def test_match_assigns_alerts_to_incidents_and_counts_false_ones():
    incidents = [{"type": "surge", "junction": "J1", "lane": "S1_J1_0", "start": 1000, "duration": 300},
                 {"type": "dropout", "junction": "J2", "lane": None, "start": 2000, "duration": 60},
                 {"type": "breakdown", "junction": "J3", "lane": "N3_J3_0", "start": 3000, "duration": 240}]
    a = lambda key, j, lane, type_, rule, at: {"key": key, "junction": j, "lane": lane, "type": type_, "rule": rule, "at": at}
    alerts = [a("1", "J1", "S1_J1_0", "CONGESTION", "robust_z", 1060),
              a("2", "J1", "S1_J1_0", "CONGESTION", "queue_growth", 1090),
              a("3", "J2", None, "DATA_QUALITY", "no_frames", 2020),
              a("4", "J4", "S4_J4_0", "CONGESTION", "robust_z", 1500),          # nothing happened there: false
              a("5", "J1", "S1_J1_0", "CONGESTION", "robust_z", 500)]           # inside the warm-up: ignored
    m = match(incidents, alerts, warmup_s=600)
    surge, dropout, breakdown = m["incidents"]
    assert surge["detected"] and surge["primaryLatency"] == 60 and surge["latency"]["queue_growth"] == 90
    assert dropout["primaryLatency"] == 20 and not breakdown["detected"]
    assert [x["key"] for x in m["falseAlerts"]] == ["4"] and m["matchedAlerts"] == 3 and m["dropoutCongestion"] == 0
    s = summarise([{"lanes": 16, "duration": 3600, **m}])
    assert s["recall"] == round(2 / 3, 3) and s["precision"] == 0.75 and s["perType"]["surge"]["primaryWithin30s"] == 0

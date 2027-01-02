"""Algorithm 8: windows, robust baseline and the anomaly rules of Table 68."""
import random

import pytest

from tos_worker.anomaly import (FORGET_AFTER_CLEAR_WINDOWS, MIN_BASELINE, WINDOW_S, AnomalyDetector, Baseline,
                                LaneWindows, robust_z)


def detector(**kw):
    return AnomalyDetector("INT-001", "CAM-001-N", {"N1": {"capacity": 8, "lengthPx": 400}, "E1": {"capacity": 8}}, **kw)


def run(d, seconds, sample, start=0, tracks=None):
    """Feeds `seconds` of samples; sample(t, lane) -> dict(density, queue, speed, frame, green)."""
    alerts = []
    for t in range(start, start + seconds):
        for lane in d.lanes:
            d.add(lane, **sample(t, lane))
        alerts += d.tick(float(t), tracks(t) if tracks else None)
    return alerts


rng = random.Random(3)
normal = lambda t, lane: {"density": 0.1 + rng.uniform(-0.05, 0.05), "queue": rng.randint(0, 2), "speed": 8.0, "green": t % 60 < 30}


def test_robust_z_and_baseline():
    values = [0.30, 0.31, 0.29, 0.30, 0.32, 0.28, 0.30, 0.31, 0.29, 0.30, 0.30, 0.31]
    assert robust_z(0.30, values) == pytest.approx(0.0, abs=0.01)
    assert robust_z(0.60, values) > 3.5
    b = Baseline()
    for v in values[:-1]:
        b.learn(v)
    assert not b.ready() and b.z(0.9) == 0.0                         # not enough history yet
    b.learn(values[-1])
    assert b.ready() and b.mean() == pytest.approx(0.3, abs=0.01)


def test_window_closes_mean_density_max_queue_and_counts_frames():
    w = LaneWindows()
    for i in range(10):
        w.add(0.2 + i / 100, i % 4, 5.0, frame=i < 8, green=True)
    win = w.close()
    assert win.frames == 8 and win.queue == 3 and win.density == pytest.approx(0.235, abs=1e-3)


def test_no_false_alerts_on_normal_traffic():
    d = detector()
    assert run(d, 1800, normal) == []


def test_congestion_after_two_consecutive_high_windows_within_30_s():
    d = detector()
    run(d, 600, normal)                                              # build the baseline
    onset = 600
    alerts = run(d, 60, lambda t, l: {"density": 0.9 if l == "N1" else 0.1, "queue": 2, "speed": 8.0, "frame": True}, start=onset)
    cong = [a for a in alerts if a.type == "CONGESTION"]
    assert cong and cong[0].lane_id == "N1" and cong[0].severity == "MEDIUM" and cong[0].rule == "robust_z"
    assert cong[0].detected_at - onset <= 30                         # Table 68: <= 30 s
    assert len([a for a in alerts if a.type == "CONGESTION"]) == 1  # one alert, not one per window


def test_mad_floor_is_one_vehicle_per_lane():
    d = AnomalyDetector("INT-001", None, {"N1": {"capacity": 8}, "E1": {"capacity": 4}})
    assert d.mad_floor == {"N1": 0.125, "E1": 0.25} and not d.phase_aware
    steady = lambda t, l: {"density": 0.1, "queue": 0, "speed": 8.0}
    run(d, 600, steady)                                              # MAD 0: only the floor limits z
    two_more = lambda t, l: {"density": 0.1 + 2 * d.mad_floor[l], "queue": 0, "speed": 8.0}
    assert run(d, 60, two_more, start=600) == []                     # two extra vehicles are ordinary traffic


def test_queue_growth_raises_congestion_to_high():
    d = detector()
    run(d, 600, normal)
    growing = lambda t, l: {"density": 0.11, "queue": (t - 600) // WINDOW_S + 1 if l == "E1" else 1, "speed": 8.0}
    alerts = run(d, 80, growing, start=600)
    high = [a for a in alerts if a.type == "CONGESTION" and a.severity == "HIGH"]
    assert high and high[0].lane_id == "E1" and high[0].rule == "queue_growth"


def test_breakdown_needs_15_s_stationary_away_from_queue_and_stop_line():
    d = detector()
    run(d, 60, normal)
    stuck = lambda t: [{"laneId": "N1", "stationaryS": t - 60, "toStopLine": 40, "gapAhead": 60, "metric": True}]
    alerts = run(d, 20, normal, start=60, tracks=stuck)
    bd = [a for a in alerts if a.type == "BREAKDOWN"]
    assert len(bd) == 1 and bd[0].detected_at == 75 and bd[0].severity == "HIGH"
    d2 = detector()
    queued = lambda t: [{"laneId": "N1", "stationaryS": 30, "toStopLine": 40, "gapAhead": 5, "metric": True}]
    assert run(d2, 20, normal, tracks=queued) == []                  # waiting in a queue is not a breakdown
    d3 = detector()
    image = lambda t: [{"laneId": "N1", "stationaryS": 20, "toStopLine": 60, "gapAhead": 100, "metric": False}]
    assert [a.type for a in run(d3, 5, normal, tracks=image)] == ["BREAKDOWN"]   # 10% / 20% of 400 px


def test_dropout_is_data_quality_and_never_congestion():
    d = detector()
    run(d, 600, normal)
    dropped = lambda t, l: {"density": 0.0, "queue": 0, "speed": None, "frame": False}
    alerts = run(d, 60, dropped, start=600)
    assert [a.type for a in alerts] == ["DATA_QUALITY"]
    assert alerts[0].detected_at - 600 <= 30
    back = run(d, 120, normal, start=660)
    assert all(a.type != "CONGESTION" for a in back)                 # the gap is not learned or reported


def test_low_speed_during_green_suggests_an_accident():
    d = detector()
    run(d, 600, normal)
    crawl = lambda t, l: {"density": 0.1, "queue": 1, "speed": 1.0 if l == "N1" else 8.0, "green": True}
    alerts = run(d, 130, crawl, start=600)
    acc = [a for a in alerts if a.type == "ACCIDENT"]
    assert acc and acc[0].lane_id == "N1" and acc[0].detected_at - 600 <= 130


def test_alert_can_repeat_only_after_the_condition_has_been_quiet():
    d = detector()
    run(d, 600, normal)
    jam = lambda t, l: {"density": 0.9 if l == "N1" else 0.1, "queue": 2, "speed": 8.0}
    first = run(d, 60, jam, start=600)
    run(d, (FORGET_AFTER_CLEAR_WINDOWS + 2) * WINDOW_S, normal, start=660)
    again = run(d, 60, jam, start=660 + (FORGET_AFTER_CLEAR_WINDOWS + 2) * WINDOW_S)
    assert len([a for a in first if a.type == "CONGESTION"]) == 1 and len([a for a in again if a.type == "CONGESTION"]) == 1
    assert MIN_BASELINE <= 12


def test_wrong_way_when_a_vehicle_moves_away_from_the_stop_line():
    d = detector()
    run(d, 60, normal)
    away = lambda t: [{"laneId": "N1", "trackId": 7, "stationaryS": 0, "toStopLine": 300, "gapAhead": 99, "metric": False,
                       "awayPx": (t - 60) * 20, "lengthPx": 400}]
    ww = [a for a in run(d, 10, normal, start=60, tracks=away) if a.type == "WRONG_WAY"]
    assert len(ww) == 1 and ww[0].detected_at == 65 and ww[0].severity == "HIGH" and ww[0].details["trackId"] == 7   # 100 px = 25%
    d2 = detector()
    towards = lambda t: [{"laneId": "N1", "trackId": 8, "stationaryS": 0, "toStopLine": 200, "gapAhead": 99, "metric": False,
                          "awayPx": 0.0, "lengthPx": 400}]
    assert [a for a in run(d2, 20, normal, tracks=towards) if a.type == "WRONG_WAY"] == []

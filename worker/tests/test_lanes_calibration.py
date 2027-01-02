import numpy as np
import pytest

from tos_worker.calibration import fit_config, fit_homography, homography_of, project, validate
from tos_worker.detector import Detection
from tos_worker.lanes import LaneTracker, colour_of

# Synthetic camera: ground (x, y metres) -> image pixels by a known homography.
H_TRUE_INV = np.array([[20.0, 2.0, 300.0], [0.5, -6.0, 700.0], [0.0, 0.004, 1.0]])


def to_image(ground):
    return project(H_TRUE_INV, ground)


GROUND_REF = [[0, 0], [7, 0], [0, 40], [7, 40], [3.5, 20], [0, 60]]
GROUND_CHECK = [[3.5, 10], [7, 30], [3.5, 70]]


def test_homography_recovers_ground_coordinates():
    H = fit_homography(to_image(GROUND_REF), GROUND_REF)
    assert np.allclose(project(H, to_image(GROUND_CHECK)), GROUND_CHECK, atol=1e-6)


def test_validation_passes_and_fails_on_the_documented_limits():
    H = fit_homography(to_image(GROUND_REF), GROUND_REF)
    ok = validate(H, to_image(GROUND_CHECK), GROUND_CHECK)
    assert ok["status"] == "CALIBRATED" and ok["errorNearM"] < 0.01
    bad = validate(H, to_image(GROUND_CHECK), [[3.5, 10.8], [7, 30], [3.5, 70]])   # 0.8 m error near
    assert bad["status"] == "FAILED" and bad["errorNearM"] == pytest.approx(0.8, abs=1e-3)


def test_fit_requires_four_points_and_validation():
    with pytest.raises(ValueError):
        fit_homography([[0, 0], [1, 0], [0, 1]], [[0, 0], [1, 0], [0, 1]])
    assert fit_config({"lanes": []})["status"] == "UNCALIBRATED"
    no_check = fit_config({"reference": {"imagePoints": to_image(GROUND_REF).tolist(), "groundPoints": GROUND_REF}})
    assert no_check["status"] == "FAILED"
    full = fit_config({"reference": {"imagePoints": to_image(GROUND_REF).tolist(), "groundPoints": GROUND_REF},
                       "check": {"imagePoints": to_image(GROUND_CHECK).tolist(), "groundPoints": GROUND_CHECK}})
    assert full["status"] == "CALIBRATED" and homography_of(full).shape == (3, 3)


LANES = [
    {"id": "N1", "polygon": [[0, 0], [100, 0], [100, 200], [0, 200]], "capacity": 4},
    {"id": "N2", "polygon": [[100, 0], [200, 0], [200, 200], [100, 200]]},
]


def det(tid, x, y, cls="car"):
    return Detection(tid, cls, 0.9, (x - 10, y - 20, x + 10, y))


def test_assigns_vehicles_to_lanes_by_ground_point_and_computes_density():
    t = LaneTracker(LANES)
    t.update([det(1, 50, 100), det(2, 60, 150), det(3, 150, 50), det(4, 500, 500)], ts=0.0)
    m = t.metrics(0.0)
    assert m["N1"]["count"] == 2 and m["N1"]["density"] == 0.5 and m["N1"]["colour"] == "amber"
    assert m["N2"]["count"] == 1 and m["N2"]["density"] == 1.0   # uncalibrated: capacity = observed max
    assert m["N1"]["metric"] is False and m["N1"]["meanSpeed"] is None


def test_class_weights_change_the_weighted_count():
    t = LaneTracker(LANES, weights={"bus": 2.5, "motorcycle": 0.5})
    t.update([det(1, 50, 100, "bus"), det(2, 50, 150, "motorcycle")], ts=0.0)
    assert t.metrics(0.0)["N1"]["weighted"] == 3.0


def test_stationary_vehicles_form_the_queue():
    t = LaneTracker(LANES)
    for i in range(21):                       # 2 s at 10 FPS
        ts = i * 0.1
        t.update([det(1, 50, 100), det(2, 50, 20 + i * 8)], ts)   # 1 waits, 2 drives through
    m = t.metrics(2.0)
    assert m["N1"]["queue"] == 1


def test_each_track_is_counted_once_per_window():
    t = LaneTracker(LANES)
    for i in range(5):
        t.update([det(1, 50, 100), det(2, 150, 100)], ts=i * 0.1)
    assert t.drain_seen() == {"N1": 1, "N2": 1}
    assert t.drain_seen() == {"N1": 0, "N2": 0}


def test_metric_mode_uses_lane_length_for_capacity_and_reports_speed():
    H = fit_homography(to_image(GROUND_REF), GROUND_REF)
    poly = to_image([[0, 0], [7, 0], [7, 30], [0, 30]]).tolist()   # 30 m lane -> capacity 4
    t = LaneTracker([{"id": "N1", "polygon": poly}], H=H)
    assert t.lanes[0].length_m == pytest.approx(30, abs=0.01)
    for i in range(21):
        x, y = to_image([[3.5, 25 - i * 0.5]])[0]                  # 5 m/s towards the stop line
        t.update([Detection(9, "car", 0.9, (x - 5, y - 10, x + 5, y))], ts=i * 0.1)
    m = t.metrics(2.0)["N1"]
    assert m["metric"] is True and m["density"] == 0.25 and m["meanSpeed"] == pytest.approx(5.0, abs=0.05)


def test_colours_follow_shared_thresholds():
    assert [colour_of(d) for d in (0.39, 0.4, 0.7, 0.71)] == ["green", "amber", "amber", "red"]


def test_breakdown_inputs_from_stop_line_geometry():
    t = LaneTracker([{"id": "N1", "polygon": [[0, 0], [100, 0], [100, 400], [0, 400]], "capacity": 8}])
    for i in range(30):                                  # vehicle 1 parked at y=150, vehicle 2 queued near the line
        t.update([det(1, 50, 150), det(2, 50, 380)], ts=i * 0.5)
    rows = t.breakdown_tracks(14.5, {"N1": [[0, 400], [100, 400]]})
    parked = next(r for r in rows if r["toStopLine"] > 200)
    queued = next(r for r in rows if r["toStopLine"] < 50)
    assert parked["stationaryS"] == 14.5 and parked["toStopLine"] == 250 and parked["gapAhead"] == 230
    assert queued["gapAhead"] == float("inf")          # nothing ahead of the first vehicle in the queue
    assert t.breakdown_tracks(14.5, {}) == []           # lanes without a stop line are skipped


def test_wrong_way_input_is_the_distance_gained_from_the_stop_line():
    t = LaneTracker([{"id": "N1", "polygon": [[0, 0], [100, 0], [100, 400], [0, 400]], "capacity": 8}])
    line = {"N1": [[0, 400], [100, 400]]}
    rows = []
    for i in range(7):                                   # track 3 drives away from the stop line at 30 px/s
        t.update([det(3, 50, 350 - 30 * i)], ts=float(i))
        rows = t.breakdown_tracks(float(i), line)
    assert rows[0]["trackId"] == 3 and rows[0]["awayPx"] == 180 and rows[0]["lengthPx"] == 400
    t2 = LaneTracker([{"id": "N1", "polygon": [[0, 0], [100, 0], [100, 400], [0, 400]], "capacity": 8}])
    for i in range(7):                                   # normal traffic approaches the line
        t2.update([det(4, 50, 100 + 30 * i)], ts=float(i))
        rows = t2.breakdown_tracks(float(i), line)
    assert rows[0]["awayPx"] == 0

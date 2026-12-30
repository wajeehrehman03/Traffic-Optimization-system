"""S5-8 calibration replay: false CONGESTION alerts counted from recorded per-second densities."""
from tos_worker.anomaly_sim import CAPACITY, ONE_VEHICLE, replay


def test_one_vehicle_is_one_over_capacity():
    assert CAPACITY == 8 and ONE_VEHICLE == 0.125


def test_replay_counts_false_alerts_after_warmup_only():
    arrivals = {"A": [(0.25 if t % 600 >= 570 else 0.0, t % 60 < 30) for t in range(3600)]}   # two cars wait now and then
    assert replay(arrivals, 600, 4.0, False, ONE_VEHICLE) == 0       # ordinary arrivals stay below z 4 with the floor
    assert replay(arrivals, 600, 4.0, False, 0.02) > 0               # a tiny floor turns the same traffic into alerts
    assert replay(arrivals, 3600, 4.0, False, 0.02) == 0             # nothing counted inside the warm-up

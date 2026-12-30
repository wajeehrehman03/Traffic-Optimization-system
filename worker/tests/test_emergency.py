"""Algorithm 3: an emergency track is confirmed after N consecutive frames at or above T_e, once per track."""
from tos_worker.detector import Detection
from tos_worker.emergency import EmergencyConfirmer


def amb(tid, conf, cls="ambulance"):
    return Detection(tid, cls, conf, (0, 0, 10, 10))


def test_confirms_after_three_consecutive_frames_above_threshold():
    c = EmergencyConfirmer(0.5, 3)
    assert c.update([amb(1, 0.6)]) == []
    assert c.update([amb(1, 0.7)]) == []
    out = c.update([amb(1, 0.8)])
    assert [(d.track_id, conf) for d, conf in out] == [(1, 0.7)]       # mean confidence of the streak


def test_a_low_frame_resets_the_streak():
    c = EmergencyConfirmer(0.5, 3)
    for conf in (0.6, 0.6, 0.4, 0.6, 0.6):
        assert c.update([amb(1, conf)]) == []
    assert len(c.update([amb(1, 0.6)])) == 1


def test_each_track_confirmed_once_and_vehicles_ignored():
    c = EmergencyConfirmer(0.5, 2)
    c.update([amb(1, 0.9), Detection(2, "car", 0.99, (0, 0, 1, 1))])
    assert len(c.update([amb(1, 0.9)])) == 1
    assert c.update([amb(1, 0.9)]) == [] and c.update([amb(1, 0.9)]) == []


def test_untracked_detections_never_confirm():
    c = EmergencyConfirmer(0.5, 1)
    assert c.update([Detection(None, "fire engine", 0.99, (0, 0, 1, 1))]) == []


def test_settings_from_the_backend_apply():
    c = EmergencyConfirmer()
    c.configure(0.6, 2)
    assert (c.threshold, c.frames) == (0.6, 2)
    c.update([amb(5, 0.65, "police vehicle")])
    assert len(c.update([amb(5, 0.65, "police vehicle")])) == 1

from tos_worker.precompute import CLASSES, crossings_for, normalise, summarise


def test_normalise_to_per_mille_of_the_frame():
    assert normalise((64, 36, 128, 108), 640, 360) == [100, 100, 100, 200]


def test_crossing_is_recorded_when_the_ground_point_passes_the_line():
    # track 7 moves down across y = 620 (bottom edge 600 -> 640); track 8 stays above; untracked boxes are ignored
    frames = [
        [[7, 0, 80, 100, 500, 50, 100], [8, 2, 70, 300, 100, 60, 100], [-1, 0, 50, 0, 0, 10, 10]],
        [[7, 0, 82, 100, 540, 50, 100], [8, 2, 71, 300, 110, 60, 100]],
    ]
    assert crossings_for(frames, line=0.62) == [{"frame": 1, "track": 7, "cls": 0}]


def test_summary_counts_unique_tracks_per_class_and_emergency_frames():
    amb = CLASSES.index("ambulance")
    frames = [[[1, 0, 60, 0, 0, 1, 1], [2, amb, 55, 0, 0, 1, 1]], [[1, 0, 70, 0, 0, 1, 1]], []]
    s = summarise(frames)
    assert s["uniqueTracks"] == 2
    assert s["tracksPerClass"]["car"] == 1 and s["tracksPerClass"]["ambulance"] == 1
    assert s["meanConfidencePct"] == 61.7
    assert s["maxVehiclesInFrame"] == 2
    assert s["emergencyFrames"] == 1

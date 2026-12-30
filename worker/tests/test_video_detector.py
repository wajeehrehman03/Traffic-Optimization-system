import threading
from types import SimpleNamespace

import numpy as np

from tos_worker.detector import Detection, to_detections
from tos_worker.video import Frame, LatestFrameBuffer, sample_step


def test_sample_step_matches_target_fps():
    assert sample_step(30, 10) == 3
    assert sample_step(25, 10) == 2   # 12.5 FPS, closest whole step
    assert sample_step(24, 10) == 2
    assert sample_step(5, 10) == 1
    assert sample_step(0, 10) == 1


def test_buffer_keeps_newest_frames_and_counts_drops():
    buf = LatestFrameBuffer(maxlen=2)
    for i in range(5):
        buf.put(Frame(i, float(i), None))
    assert buf.dropped == 3
    assert [buf.get(0).index, buf.get(0).index] == [3, 4]
    assert buf.get(0) is None


def test_buffer_get_wakes_on_close():
    buf = LatestFrameBuffer()
    out = []
    t = threading.Thread(target=lambda: out.append(buf.get(timeout=5)))
    t.start()
    buf.close()
    t.join(2)
    assert out == [None]


def test_ground_point_is_bottom_centre():
    assert Detection(1, "car", 0.9, (100, 50, 200, 150)).ground_point == (150.0, 150)


class _T(list):
    """Minimal stand-in for an Ultralytics tensor: supports tolist() and int().tolist()."""
    def tolist(self):
        return list(self)

    def int(self):
        return _T(int(x) for x in self)


class _Boxes:
    def __init__(self, xyxy, conf, cls, ids):
        self.xyxy, self.conf, self.cls = _T(xyxy), _T(conf), _T(cls)
        self.id = None if ids is None else _T(ids)

    def __len__(self):
        return len(self.xyxy)


def _result(xyxy, conf, cls, ids):
    return SimpleNamespace(boxes=_Boxes(xyxy, conf, cls, ids))


def test_to_detections_maps_classes_ids_and_filters_confidence():
    names = {0: "car", 2: "bus"}
    r = _result([[0, 0, 10, 10], [5, 5, 20, 20]], [0.9, 0.1], [0, 2], [7, 8])
    dets = to_detections(r, names, min_conf=0.2)
    assert dets == [Detection(7, "car", 0.9, (0.0, 0.0, 10.0, 10.0))]


def test_to_detections_without_tracks_or_boxes():
    names = {0: "car"}
    assert to_detections(_result([[0, 0, 1, 1]], [0.5], [0], None), names)[0].track_id is None
    assert to_detections(SimpleNamespace(boxes=None), names) == []
    assert np.isclose(to_detections(_result([[0, 0, 1, 1]], [0.5], [0], [3]), names)[0].conf, 0.5)


def test_prompt_variants_are_reported_under_the_canonical_class():
    from tos_worker.prompts import alias_map
    names = {0: "tuk tuk", 1: "car"}
    dets = to_detections(_result([[0, 0, 1, 1], [0, 0, 2, 2]], [0.9, 0.8], [0, 1], [1, 2]), names,
                         aliases=alias_map("variants"))
    assert [d.cls for d in dets] == ["auto rickshaw", "car"]


def test_per_class_thresholds_filter_detections():
    from tos_worker.config import DEFAULT_CLASS_THRESHOLDS
    from tos_worker.detector import apply_class_thresholds
    dets = [Detection(1, "car", 0.31, (0, 0, 1, 1)), Detection(2, "car", 0.29, (0, 0, 1, 1)),
            Detection(3, "auto rickshaw", 0.21, (0, 0, 1, 1)), Detection(4, "unknown", 0.99, (0, 0, 1, 1))]
    assert [d.track_id for d in apply_class_thresholds(dets, DEFAULT_CLASS_THRESHOLDS)] == [1, 3]

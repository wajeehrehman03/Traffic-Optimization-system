import base64

import numpy as np

from tos_worker.annotate import MAX_BASE64_CHARS, annotate, encode_jpeg
from tos_worker.detector import Detection


def test_annotate_draws_on_a_copy():
    img = np.zeros((720, 1280, 3), dtype=np.uint8)
    out = annotate(img, [Detection(3, "bus", 0.9, (100, 100, 300, 250))], [{"polygon": [[0, 0], [50, 0], [50, 50]]}])
    assert img.sum() == 0 and out.sum() > 0


def test_encode_jpeg_resizes_to_480_px_and_stays_under_the_cap():
    img = (np.random.default_rng(1).random((720, 1280, 3)) * 255).astype(np.uint8)
    data = encode_jpeg(img)
    raw = base64.b64decode(data)
    assert raw[:2] == b"\xff\xd8" and len(data) <= MAX_BASE64_CHARS
    import cv2
    assert cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR).shape[:2] == (270, 480)

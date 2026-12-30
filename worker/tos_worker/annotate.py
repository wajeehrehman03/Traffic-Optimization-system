"""Annotated preview frames (VD-04): boxes, class labels and track IDs drawn by the worker, sent as a small JPEG.

Spark plan: no Cloud Storage; the JPEG (about 20-60 KB base64 at 480 px) is written to cameraPreviews/{id} in
Firestore, only while an operator has the preview open, at most every PREVIEW_INTERVAL_S.
"""
from __future__ import annotations

import base64

import numpy as np

PREVIEW_INTERVAL_S = 2.0
PREVIEW_WIDTH = 480
JPEG_QUALITY = 60
MAX_BASE64_CHARS = 300_000

COLOURS = {  # BGR
    "car": (255, 191, 0), "motorcycle": (0, 215, 255), "bus": (0, 140, 255), "truck": (60, 60, 230),
    "auto rickshaw": (180, 105, 255), "ambulance": (255, 255, 255), "fire engine": (0, 0, 255),
    "police vehicle": (255, 0, 0),
}


def annotate(image, detections, lanes_cfg=None):
    """Returns a copy of the frame with lane polygons, boxes and '<class> #<track>' labels."""
    import cv2

    out = image.copy()
    for lane in lanes_cfg or []:
        cv2.polylines(out, [np.asarray(lane["polygon"], dtype=np.int32)], True, (0, 200, 255), 1)
    for d in detections:
        x1, y1, x2, y2 = (int(v) for v in d.box)
        colour = COLOURS.get(d.cls, (200, 200, 200))
        cv2.rectangle(out, (x1, y1), (x2, y2), colour, 2)
        label = d.cls if d.track_id is None else f"{d.cls} #{d.track_id}"
        (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
        cv2.rectangle(out, (x1, max(0, y1 - th - 6)), (x1 + tw + 4, y1), colour, -1)
        cv2.putText(out, label, (x1 + 2, max(th, y1 - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 1, cv2.LINE_AA)
    return out


def encode_jpeg(image, width: int = PREVIEW_WIDTH, quality: int = JPEG_QUALITY) -> str:
    """Resizes to `width` and returns base64 JPEG, lowering quality if it would exceed the size cap."""
    import cv2

    h, w = image.shape[:2]
    small = cv2.resize(image, (width, round(h * width / w)), interpolation=cv2.INTER_AREA) if w > width else image
    for q in (quality, 45, 30):
        ok, buf = cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, q])
        data = base64.b64encode(buf.tobytes()).decode("ascii")
        if ok and len(data) <= MAX_BASE64_CHARS:
            return data
    raise ValueError("preview frame too large")

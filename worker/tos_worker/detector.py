"""YOLOE inference handler (Algorithm 1, S2-2): pretrained detector + ByteTrack, no training.

The OpenVINO export has the text prompts baked in, so it runs on the processor or Intel integrated graphics
(this project has no NVIDIA GPU). A PyTorch .pt checkpoint is also accepted; prompts are then set at load time.
"""
from __future__ import annotations

from dataclasses import dataclass

from .config import VEHICLE_PROMPTS, EMERGENCY_PROMPTS


@dataclass(frozen=True)
class Detection:
    track_id: int | None
    cls: str
    conf: float
    box: tuple[float, float, float, float]  # x1, y1, x2, y2 in pixels

    @property
    def ground_point(self) -> tuple[float, float]:
        """Bottom-centre of the box: where the vehicle touches the road (Algorithm 5, step 1)."""
        x1, _, x2, y2 = self.box
        return ((x1 + x2) / 2.0, y2)


def to_detections(result, names: dict[int, str], min_conf: float = 0.0) -> list[Detection]:
    """Convert an Ultralytics result into plain Detection objects."""
    boxes = result.boxes
    if boxes is None or len(boxes) == 0:
        return []
    xyxy = boxes.xyxy.tolist()
    confs = boxes.conf.tolist()
    classes = boxes.cls.int().tolist()
    ids = boxes.id.int().tolist() if boxes.id is not None else [None] * len(xyxy)
    return [
        Detection(tid, names[c], float(cf), tuple(float(v) for v in b))
        for b, cf, c, tid in zip(xyxy, confs, classes, ids)
        if cf >= min_conf
    ]


class YoloeDetector:
    """Loads YOLOE once and runs detection + tracking on each sampled frame."""

    def __init__(self, model_path: str, device: str = "intel:gpu", imgsz: int = 480, conf: float = 0.25,
                 prompts: tuple[str, ...] = VEHICLE_PROMPTS + EMERGENCY_PROMPTS):
        from ultralytics import YOLO, YOLOE  # heavy import kept local so tests run without it

        if model_path.endswith(".pt"):
            self.model = YOLOE(model_path)
            self.model.set_classes(list(prompts), self.model.get_text_pe(list(prompts)))
            self.device = "cpu"
        else:
            self.model = YOLO(model_path, task="segment")
            self.device = device
        self.imgsz = imgsz
        self.conf = conf
        self.names = self.model.names

    def track(self, frame) -> list[Detection]:
        result = self.model.track(frame, persist=True, tracker="bytetrack.yaml", imgsz=self.imgsz, conf=self.conf,
                                  device=self.device, verbose=False)[0]
        return to_detections(result, self.names)

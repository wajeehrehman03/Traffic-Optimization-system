"""YOLOE inference handler (Algorithm 1, S2-2): pretrained detector + ByteTrack, no training.

The OpenVINO export has the text prompts baked in, so it runs on the processor or Intel integrated graphics
(this project has no NVIDIA GPU). A PyTorch .pt checkpoint is also accepted; prompts are then set at load time.
"""
from __future__ import annotations

from dataclasses import dataclass

from .prompts import alias_map, canonical, prompt_list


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


def to_detections(result, names: dict[int, str], min_conf: float = 0.0,
                  aliases: dict[str, str] | None = None) -> list[Detection]:
    """Convert an Ultralytics result into plain Detection objects (prompt variants mapped to canonical classes)."""
    boxes = result.boxes
    if boxes is None or len(boxes) == 0:
        return []
    xyxy = boxes.xyxy.tolist()
    confs = boxes.conf.tolist()
    classes = boxes.cls.int().tolist()
    ids = boxes.id.int().tolist() if boxes.id is not None else [None] * len(xyxy)
    return [
        Detection(tid, canonical(names[c], aliases), float(cf), tuple(float(v) for v in b))
        for b, cf, c, tid in zip(xyxy, confs, classes, ids)
        if cf >= min_conf
    ]


def apply_class_thresholds(detections: list[Detection], thresholds: dict[str, float]) -> list[Detection]:
    """Keeps a detection only if its confidence reaches the threshold of its class (S2-5)."""
    return [d for d in detections if d.conf >= thresholds.get(d.cls, 1.01)]


class YoloeDetector:
    """Loads YOLOE once and runs detection + tracking on each sampled frame."""

    def __init__(self, model_path: str, device: str = "intel:gpu", imgsz: int = 480, conf: float = 0.25,
                 prompt_set: str = "default", class_thresholds: dict[str, float] | None = None, half: bool = False):
        from ultralytics import YOLO, YOLOE  # heavy import kept local so tests run without it

        self.aliases = alias_map(prompt_set)
        if model_path.endswith(".pt"):
            prompts = prompt_list(prompt_set)
            self.model = YOLOE(model_path)
            self.model.set_classes(prompts, self.model.get_text_pe(prompts))
            self.device = "cpu" if device.startswith("intel") else device   # e.g. cuda:0 on a GPU machine
        else:
            self.model = YOLO(model_path, task="segment")
            self.device = device
        self.imgsz = imgsz
        self.half = half and str(self.device).startswith("cuda")              # FP16 only on NVIDIA GPUs
        self.class_thresholds = class_thresholds
        # The model runs at the lowest class threshold; stricter classes are filtered afterwards.
        self.conf = min(class_thresholds.values()) if class_thresholds else conf
        self.names = self.model.names

    def track(self, frame) -> list[Detection]:
        result = self.model.track(frame, persist=True, tracker="bytetrack.yaml", imgsz=self.imgsz, conf=self.conf,
                                  device=self.device, half=self.half, verbose=False)[0]
        dets = to_detections(result, self.names, aliases=self.aliases)
        return apply_class_thresholds(dets, self.class_thresholds) if self.class_thresholds else dets

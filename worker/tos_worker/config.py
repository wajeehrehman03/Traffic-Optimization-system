"""Worker settings, read from environment variables (never hard-coded secrets)."""
import json
import os
from dataclasses import dataclass, field

VEHICLE_PROMPTS = ("car", "motorcycle", "bus", "truck", "auto rickshaw")
EMERGENCY_PROMPTS = ("ambulance", "fire engine", "police vehicle")

# Passenger-car-unit weights for lane density (Algorithm 5).
CLASS_WEIGHTS = {"car": 1.0, "motorcycle": 0.5, "auto rickshaw": 0.8, "bus": 2.5, "truck": 2.5}

# Starting per-class confidence thresholds. They are replaced by the TID6 sweep on the calibration split
# (python -m tos_worker.evaluation --sweep > thresholds.json; CLASS_THRESHOLDS_FILE=thresholds.json).
DEFAULT_CLASS_THRESHOLDS = {
    "car": 0.30, "motorcycle": 0.25, "bus": 0.30, "truck": 0.30, "auto rickshaw": 0.20,
    "ambulance": 0.35, "fire engine": 0.35, "police vehicle": 0.35,
}

# Same thresholds as packages/shared (DM-01): green < 0.40 <= amber <= 0.70 < red.
DENSITY_THRESHOLDS = {"amber": 0.4, "red": 0.7}


@dataclass(frozen=True)
class WorkerConfig:
    api_base_url: str = field(default_factory=lambda: os.environ.get("API_BASE_URL", "http://localhost:5000/api"))
    model_path: str = field(default_factory=lambda: os.environ.get("YOLOE_MODEL", "yoloe-11s-seg_openvino_model"))
    device: str = field(default_factory=lambda: os.environ.get("YOLOE_DEVICE", "intel:gpu"))
    imgsz: int = field(default_factory=lambda: int(os.environ.get("YOLOE_IMGSZ", "480")))
    sample_fps: float = field(default_factory=lambda: float(os.environ.get("SAMPLE_FPS", "10")))
    uplink_interval_s: float = field(default_factory=lambda: float(os.environ.get("UPLINK_INTERVAL_S", "5")))
    snapshot_interval_s: float = field(default_factory=lambda: float(os.environ.get("SNAPSHOT_INTERVAL_S", "60")))
    state_heartbeat_s: float = field(default_factory=lambda: float(os.environ.get("STATE_HEARTBEAT_S", "30")))
    worker_id: str = field(default_factory=lambda: os.environ.get("WORKER_ID", "site-1"))
    worker_token: str = field(default_factory=lambda: os.environ.get("WORKER_TOKEN", ""), repr=False)

    prompt_set: str = field(default_factory=lambda: os.environ.get("PROMPT_SET", "default"))
    thresholds_file: str = field(default_factory=lambda: os.environ.get("CLASS_THRESHOLDS_FILE", ""))

    @property
    def class_thresholds(self) -> dict[str, float]:
        """Defaults overridden by the sweep output file, if configured."""
        out = dict(DEFAULT_CLASS_THRESHOLDS)
        if self.thresholds_file:
            with open(self.thresholds_file, encoding="utf-8") as f:
                out.update({k: float(v) for k, v in json.load(f).items() if k in out})
        return out

    @property
    def prompts(self) -> tuple[str, ...]:
        return VEHICLE_PROMPTS + EMERGENCY_PROMPTS

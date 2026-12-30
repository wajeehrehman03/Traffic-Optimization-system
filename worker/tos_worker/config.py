"""Worker settings, read from environment variables (never hard-coded secrets)."""
import os
from dataclasses import dataclass, field

VEHICLE_PROMPTS = ("car", "motorcycle", "bus", "truck", "auto rickshaw")
EMERGENCY_PROMPTS = ("ambulance", "fire engine", "police vehicle")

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

    @property
    def prompts(self) -> tuple[str, ...]:
        return VEHICLE_PROMPTS + EMERGENCY_PROMPTS

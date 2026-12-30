"""Emergency vehicle detection with temporal confirmation (Algorithm 3, S5-1 and S5-2).

The emergency prompts (ambulance, fire engine, police vehicle) run in the same YOLOE model as the vehicle prompts.
A track is confirmed only after N consecutive processed frames at or above the threshold T_e (defaults 0.50 and 3,
configurable in settings/system, EV-03). Each track is confirmed once. Confirmation only raises an event with status
PENDING_ROUTE - it never starts a corridor; an operator has to confirm the route first (Algorithm 12).
"""
from __future__ import annotations

from dataclasses import dataclass, field

from .config import EMERGENCY_PROMPTS
from .detector import Detection

FORGET_AFTER_FRAMES = 50   # tracks not seen for this many frames are dropped from the streak table


@dataclass
class _Streak:
    count: int = 0
    conf_sum: float = 0.0
    label: str = ""
    last_seen: int = 0


@dataclass
class EmergencyConfirmer:
    threshold: float = 0.5
    frames: int = 3
    streaks: dict[int, _Streak] = field(default_factory=dict)
    confirmed: set[int] = field(default_factory=set)
    frame_no: int = 0

    def configure(self, threshold: float | None = None, frames: int | None = None) -> None:
        """Applies settings/system values received from the backend."""
        if threshold is not None:
            self.threshold = float(threshold)
        if frames is not None:
            self.frames = int(frames)

    def update(self, detections: list[Detection]) -> list[tuple[Detection, float]]:
        """Feeds one processed frame; returns (detection, mean confidence) for tracks confirmed in this frame."""
        self.frame_no += 1
        out = []
        for d in detections:
            if d.cls not in EMERGENCY_PROMPTS or d.track_id is None:
                continue
            s = self.streaks.setdefault(d.track_id, _Streak())
            s.last_seen = self.frame_no
            if d.conf >= self.threshold:
                s.count += 1
                s.conf_sum += d.conf
                s.label = d.cls
            else:
                s.count, s.conf_sum = 0, 0.0
            if s.count >= self.frames and d.track_id not in self.confirmed:
                self.confirmed.add(d.track_id)
                out.append((d, round(s.conf_sum / s.count, 3)))
        for tid in [t for t, s in self.streaks.items() if self.frame_no - s.last_seen > FORGET_AFTER_FRAMES]:
            del self.streaks[tid]
        return out

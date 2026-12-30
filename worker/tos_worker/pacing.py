"""Sampling-rate control (VD-03): keep the processing queue short by lowering the sampled FPS on purpose.

If the average processing time no longer fits the frame budget (1 / sample FPS), the rate steps down (10 -> 5 FPS,
the Version 6.1 fallback); once there is clear headroom again it steps back up. Frames skipped this way are planned,
so the frame buffer (2 frames) should not overflow; overflow drops are still counted and reported.
"""
from __future__ import annotations

STEPS = (10.0, 7.5, 5.0)
SMOOTHING = 0.2           # exponential moving average weight of the newest sample
DOWN_AT = 0.9             # step down when EMA > 90% of the frame budget ...
UP_AT = 0.6               # ... step up when EMA < 60% of the next-higher rate's budget
HOLD_FRAMES = 20          # frames to wait between changes (avoids flapping)


class AdaptiveSampler:
    def __init__(self, target_fps: float = 10.0, steps: tuple[float, ...] = STEPS):
        self.steps = tuple(s for s in steps if s <= target_fps) or (target_fps,)
        self.level = 0
        self.ema_ms: float | None = None
        self.since_change = 0
        self.changes: list[tuple[float, float]] = []   # (from_fps, to_fps)

    @property
    def fps(self) -> float:
        return self.steps[self.level]

    def observe(self, processing_ms: float) -> float | None:
        """Record one frame's processing time. Returns the new FPS when the rate changes, else None."""
        self.ema_ms = processing_ms if self.ema_ms is None else (1 - SMOOTHING) * self.ema_ms + SMOOTHING * processing_ms
        self.since_change += 1
        if self.since_change < HOLD_FRAMES:
            return None
        budget_ms = 1000.0 / self.fps
        if self.ema_ms > DOWN_AT * budget_ms and self.level < len(self.steps) - 1:
            return self._move(+1)
        if self.level > 0 and self.ema_ms < UP_AT * 1000.0 / self.steps[self.level - 1]:
            return self._move(-1)
        return None

    def _move(self, delta: int) -> float:
        old = self.fps
        self.level += delta
        self.since_change = 0
        self.changes.append((old, self.fps))
        return self.fps

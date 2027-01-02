"""Lane assignment and density (Algorithm 5, S2-4).

Each tracked vehicle's ground point is tested against the lane polygons. Per lane we keep the vehicles present now,
the track IDs seen in the current window (each counted once), and a short position history per track to find
stationary (queued) vehicles. With a homography positions are metres; without one they are image pixels and the
stationary threshold becomes 1% of the lane length (image-relative fallback).
"""
from __future__ import annotations

from collections import defaultdict, deque
from dataclasses import dataclass, field

import numpy as np

from .calibration import project
from .config import DENSITY_THRESHOLDS
from .detector import Detection

METRES_PER_QUEUED_VEHICLE = 7.5
STATIONARY_WINDOW_S = 2.0
WRONG_WAY_WINDOW_S = 6.0          # span over which a track's distance to the stop line is compared (wrong-way rule)
STATIONARY_METRES = 0.5
STATIONARY_LANE_FRACTION = 0.01


def colour_of(density: float) -> str:
    if density > DENSITY_THRESHOLDS["red"]:
        return "red"
    if density >= DENSITY_THRESHOLDS["amber"]:
        return "amber"
    return "green"


@dataclass
class Lane:
    id: str
    polygon: np.ndarray
    phase: str | None = None
    capacity: float | None = None       # configured capacity (vehicles); otherwise from length or observed max
    length_m: float | None = None
    length_px: float = 0.0
    max_weighted: float = 0.0
    seen: set = field(default_factory=set)

    @classmethod
    def from_config(cls, cfg: dict, H=None) -> "Lane":
        poly = np.asarray(cfg["polygon"], dtype=np.float32)
        length_m = cfg.get("lengthM")
        if length_m is None and H is not None:
            ground = project(H, poly)
            length_m = float(ground[:, 1].max() - ground[:, 1].min())
        length_px = float((poly.max(axis=0) - poly.min(axis=0)).max())
        return cls(cfg["id"], poly, cfg.get("phase"), cfg.get("capacity"), length_m, length_px)

    def contains(self, point) -> bool:
        import cv2

        return cv2.pointPolygonTest(self.polygon, (float(point[0]), float(point[1])), False) >= 0

    def capacity_now(self, metric: bool) -> float:
        if self.capacity:
            return float(self.capacity)
        if metric and self.length_m:
            return max(1.0, self.length_m / METRES_PER_QUEUED_VEHICLE)
        return max(1.0, self.max_weighted)  # uncalibrated: maximum observed weighted count


class LaneTracker:
    def __init__(self, lanes_cfg: list[dict], H=None, weights: dict[str, float] | None = None):
        self.H = H
        self.metric = H is not None
        self.lanes = [Lane.from_config(c, H) for c in lanes_cfg]
        self.weights = weights or {}
        self.history: dict[int, deque] = defaultdict(lambda: deque(maxlen=64))
        self.current: dict[str, list[Detection]] = {lane.id: [] for lane in self.lanes}
        self.line_dist: dict[int, deque] = defaultdict(lambda: deque(maxlen=32))   # (ts, px to stop line) per track

    def lane_of(self, det: Detection) -> Lane | None:
        return next((lane for lane in self.lanes if lane.contains(det.ground_point)), None)

    def _position(self, det: Detection) -> tuple[float, float]:
        if self.metric:
            x, y = project(self.H, [det.ground_point])[0]
            return float(x), float(y)
        return det.ground_point

    def update(self, detections: list[Detection], ts: float) -> None:
        self.current = {lane.id: [] for lane in self.lanes}
        for det in detections:
            lane = self.lane_of(det)
            if lane is None:
                continue
            self.current[lane.id].append(det)
            if det.track_id is not None:
                lane.seen.add(det.track_id)
                self.history[det.track_id].append((ts, *self._position(det)))
        for lane in self.lanes:
            lane.max_weighted = max(lane.max_weighted, self._weighted(self.current[lane.id]))

    def _weighted(self, dets: list[Detection]) -> float:
        return sum(self.weights.get(d.cls, 1.0) for d in dets)

    def _motion(self, track_id: int, now: float) -> tuple[float | None, float | None]:
        """(distance moved, speed) over the last STATIONARY_WINDOW_S; (None, None) if the track is too new."""
        pts = [p for p in self.history.get(track_id, ()) if now - p[0] <= STATIONARY_WINDOW_S]
        if len(pts) < 2 or pts[-1][0] - pts[0][0] < STATIONARY_WINDOW_S * 0.75:
            return None, None
        dist = float(np.hypot(pts[-1][1] - pts[0][1], pts[-1][2] - pts[0][2]))
        return dist, dist / (pts[-1][0] - pts[0][0])

    def metrics(self, now: float) -> dict[str, dict]:
        out = {}
        for lane in self.lanes:
            dets = self.current[lane.id]
            weighted = self._weighted(dets)
            density = min(weighted / lane.capacity_now(self.metric), 1.0)
            limit = STATIONARY_METRES if self.metric else STATIONARY_LANE_FRACTION * lane.length_px
            queue, speeds = 0, []
            for d in dets:
                if d.track_id is None:
                    continue
                dist, speed = self._motion(d.track_id, now)
                if dist is None:
                    continue
                speeds.append(speed)
                if dist < limit:
                    queue += 1
            out[lane.id] = {
                "count": len(dets),
                "weighted": round(weighted, 2),
                "density": round(density, 3),
                "queue": queue,
                "colour": colour_of(density),
                "meanSpeed": round(float(np.mean(speeds)), 2) if (speeds and self.metric) else None,
                "metric": self.metric,
            }
        return out

    def stationary_seconds(self, track_id: int, now: float, limit: float) -> float:
        """How long the track has stayed within `limit` (pixels or metres) of its latest position."""
        pts = list(self.history.get(track_id, ()))
        if not pts:
            return 0.0
        _, x, y = pts[-1]
        since = pts[-1][0]
        for ts, px, py in reversed(pts):
            if np.hypot(px - x, py - y) > limit:
                break
            since = ts
        return now - since

    def breakdown_tracks(self, now: float, stop_lines: dict[str, list]) -> list[dict]:
        """Inputs for the breakdown rule (Algorithm 8) for lanes with a stop line: stationary time, distance to the stop
        line and gap to the vehicle ahead, in image pixels (uncalibrated) or metres (calibrated)."""
        out = []
        for lane in self.lanes:
            line = stop_lines.get(lane.id)
            if not line:
                continue
            a, b = np.asarray(line[0], float), np.asarray(line[1], float)
            ab = b - a

            def to_line(p):
                p = np.asarray(p, float)
                t = np.clip(np.dot(p - a, ab) / max(np.dot(ab, ab), 1e-9), 0, 1)
                return float(np.linalg.norm(p - (a + t * ab)))

            dets = [(d, to_line(d.ground_point)) for d in self.current[lane.id] if d.track_id is not None]
            for d, dist in dets:
                ahead = [o for o, od in dets if od < dist and o is not d]
                gap = min((float(np.hypot(o.ground_point[0] - d.ground_point[0], o.ground_point[1] - d.ground_point[1]))
                           for o in ahead), default=float("inf"))
                limit = STATIONARY_METRES if self.metric else STATIONARY_LANE_FRACTION * lane.length_px
                out.append({"laneId": lane.id, "trackId": d.track_id, "stationaryS": self.stationary_seconds(d.track_id, now, limit),
                            "toStopLine": dist, "gapAhead": gap, "metric": self.metric,
                            "awayPx": self._moved_away(d.track_id, now, dist), "lengthPx": lane.length_px})
        return out

    def _moved_away(self, track_id: int, now: float, dist: float) -> float:
        """Pixels the track moved away from its lane's stop line over the last WRONG_WAY_WINDOW_S (0 if it approached or
        the track is younger than 2 s). Approach lanes end at the stop line, so traffic in them should only get closer."""
        hist = self.line_dist[track_id]
        hist.append((now, dist))
        window = [p for p in hist if now - p[0] <= WRONG_WAY_WINDOW_S]
        if len(window) < 2 or window[-1][0] - window[0][0] < 2.0:
            return 0.0
        return max(0.0, dist - window[0][1])

    def drain_seen(self) -> dict[str, int]:
        """Unique vehicles per lane since the last call (each track ID counted once per lane)."""
        counts = {lane.id: len(lane.seen) for lane in self.lanes}
        for lane in self.lanes:
            lane.seen.clear()
        return counts

    def prune(self, now: float, max_age_s: float = 10.0) -> None:
        for tid in [t for t, h in self.history.items() if not h or now - h[-1][0] > max_age_s]:
            del self.history[tid]
        for tid in [t for t, h in self.line_dist.items() if not h or now - h[-1][0] > max_age_s]:
            del self.line_dist[tid]

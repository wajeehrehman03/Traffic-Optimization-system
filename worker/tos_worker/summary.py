"""Summaries sent to the backend (S2-7).

Spark-plan write strategy (Phase 0): the live state is sent at most every UPLINK_INTERVAL_S and only when it has
changed (or a heartbeat is due); a snapshot with per-window totals is cut every SNAPSHOT_INTERVAL_S. Both intervals
are configurable, so the Version 6.1 values (2 s state, 10 s snapshot) can be restored on a paid plan.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone

from .config import VEHICLE_PROMPTS

STATE_CHANGE_THRESHOLD = 0.02


def class_key(name: str) -> str:
    """'auto rickshaw' -> 'autoRickshaw' (Firestore field names in the data model)."""
    head, *rest = name.split()
    return head + "".join(w.capitalize() for w in rest)


def iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class WindowAggregator:
    """Accumulates per-lane metrics between snapshots and decides when the live state is worth sending."""

    def __init__(self, intersection_id: str, lane_ids: list[str]):
        self.intersection_id = intersection_id
        self.lane_ids = lane_ids
        self._reset()
        self.last_sent: dict | None = None
        self.last_sent_at = 0.0

    def _reset(self) -> None:
        self.density_sum = defaultdict(float)
        self.samples = 0
        self.max_queue = defaultdict(int)
        self.track_class: dict[int, str] = {}
        self.latest_lanes: dict[str, dict] = {}
        self.latest_classes: dict[str, int] = {}

    def add(self, lane_metrics: dict[str, dict], detections) -> None:
        self.samples += 1
        for lid, m in lane_metrics.items():
            self.density_sum[lid] += m["density"]
            self.max_queue[lid] = max(self.max_queue[lid], m["queue"])
        self.latest_lanes = lane_metrics
        current = defaultdict(int)
        for d in detections:
            if d.cls not in VEHICLE_PROMPTS:
                continue
            current[class_key(d.cls)] += 1
            if d.track_id is not None:
                self.track_class[d.track_id] = d.cls
        self.latest_classes = dict(current)

    def state(self, now: float, heartbeat_s: float) -> dict | None:
        """Live state if it changed noticeably since the last one sent, or the heartbeat is due."""
        lanes = {lid: {k: m[k] for k in ("count", "weighted", "density", "queue", "colour", "meanSpeed", "metric")}
                 for lid, m in self.latest_lanes.items()}
        if not lanes:
            return None
        changed = self.last_sent is None or now - self.last_sent_at >= heartbeat_s or any(
            abs(lanes[l]["density"] - self.last_sent.get(l, {}).get("density", -1)) >= STATE_CHANGE_THRESHOLD
            or lanes[l]["count"] != self.last_sent.get(l, {}).get("count")
            or lanes[l]["queue"] != self.last_sent.get(l, {}).get("queue")
            for l in lanes)
        if not changed:
            return None
        self.last_sent, self.last_sent_at = lanes, now
        return {"intersectionId": self.intersection_id, "lanes": lanes, "classCounts": self.latest_classes,
                "capturedAt": iso(now)}

    def snapshot(self, now: float, unique_per_lane: dict[str, int]) -> dict:
        """Window totals; resets the window."""
        n = max(self.samples, 1)
        class_counts = defaultdict(int)
        for cls in self.track_class.values():
            class_counts[class_key(cls)] += 1
        snap = {
            "intersectionId": self.intersection_id,
            "windowEnd": iso(now),
            "lanes": {lid: {"count": unique_per_lane.get(lid, 0), "avgDensity": round(self.density_sum[lid] / n, 3),
                            "maxQueue": self.max_queue[lid]} for lid in self.lane_ids},
            "classCounts": dict(class_counts),
            "vehicles": sum(unique_per_lane.values()),
        }
        self._reset()
        return snap

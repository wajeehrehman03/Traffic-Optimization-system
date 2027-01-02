"""Statistical anomaly detection (Algorithm 8, AD-01): 10-second lane windows, robust baselines and alert rules.

Windows: every 10 s each lane's per-second samples are closed into one window (mean density, max queue, mean speed,
frames received). Baseline: the last 60 non-anomalous windows (10 min) per lane, with rolling mean (trend display),
median and median absolute deviation (MAD); windows that look anomalous - or arrive while an alert is active - are
never learned, so the baseline does not drift towards an incident.

Calibration (S5-8, docs/results/ad01-calibration.md, 240 incident-free SUMO lane-hours): the MAD floor decides the
false-alarm rate. A floor of one vehicle in the detection zone (1 / lane capacity) keeps ordinary arrivals - one car
more or less than usual - from looking anomalous; with that floor z > 4.0 gave 0.19 false alerts per lane-hour and
detected every injected surge within 50-70 s. Separate baselines for mostly-green and mostly-red windows (phase_aware)
did not lower the false-alarm rate, so they are off by default.

Rules (Table 68):
  primary   CONGESTION     robust z-score of density > Z_T (4.0) in 2 consecutive windows           -> MEDIUM
  primary   BREAKDOWN      a vehicle stationary >= 15 s, > 15 m before the stop line, no vehicle within 30 m
                           ahead (uncalibrated cameras: 10% and 20% of the lane length)              -> HIGH
  primary   WRONG_WAY      a tracked vehicle moves away from its approach lane's stop line by >= 25% of the lane
                           length within 6 s (approach lanes only carry traffic towards the junction) -> HIGH
  primary   DATA_QUALITY   no frames in 2 consecutive windows; other rules suspended for that camera
  secondary queue growth   queue rising in 6 consecutive windows and above 0.6 x capacity -> CONGESTION HIGH
  secondary low speed      mean speed below 2 m/s in 12 consecutive windows while the lane had green -> ACCIDENT
"""
from __future__ import annotations

import statistics
from collections import defaultdict, deque
from dataclasses import dataclass, field

WINDOW_S = 10
BASELINE_WINDOWS = 60
MIN_BASELINE = 12                 # 2 minutes of history before the z-score rule is evaluated
Z_THRESHOLD = 4.0                 # design value 3.5, raised after calibration
MAD_FLOOR = 0.02                  # density units; avoids infinite z on perfectly steady lanes (robust_z default)
MAD_SCALE = 0.6745                # robust z = 0.6745 (x - median) / MAD
QUEUE_RISE_WINDOWS = 6
QUEUE_CAPACITY_SHARE = 0.6
LOW_SPEED_MS = 2.0
LOW_SPEED_WINDOWS = 12
BREAKDOWN_STATIONARY_S = 15
BREAKDOWN_STOPLINE_M, BREAKDOWN_GAP_M = 15, 30
BREAKDOWN_STOPLINE_SHARE, BREAKDOWN_GAP_SHARE = 0.10, 0.20
WRONG_WAY_SHARE = 0.25            # share of the lane length (image pixels) a vehicle must move away from the stop line
FORGET_AFTER_CLEAR_WINDOWS = 30   # a lane can raise the same alert type again after 5 quiet minutes
SEVERITY_RANK = {"LOW": 0, "MEDIUM": 1, "HIGH": 2}


def robust_z(x: float, values, mad_floor: float = MAD_FLOOR) -> float:
    med = statistics.median(values)
    mad = statistics.median(abs(v - med) for v in values)
    return MAD_SCALE * (x - med) / max(mad, mad_floor)


@dataclass
class Window:
    density: float
    queue: int
    speed: float | None
    frames: int
    green_share: float


class LaneWindows:
    """Collects per-second samples for one lane and closes them into 10-second windows."""

    def __init__(self):
        self.samples = []

    def add(self, density: float, queue: int, speed: float | None, frame: bool, green: bool) -> None:
        self.samples.append((density, queue, speed, 1 if frame else 0, 1 if green else 0))

    def close(self) -> Window:
        s, self.samples = self.samples, []
        if not s:
            return Window(0.0, 0, None, 0, 0.0)
        speeds = [x[2] for x in s if x[2] is not None and x[3]]
        with_frames = [x for x in s if x[3]] or s
        return Window(density=round(sum(x[0] for x in with_frames) / len(with_frames), 4),
                      queue=max(x[1] for x in with_frames), speed=round(sum(speeds) / len(speeds), 2) if speeds else None,
                      frames=sum(x[3] for x in s), green_share=sum(x[4] for x in s) / len(s))


@dataclass
class Baseline:
    """Rolling baseline of non-anomalous window densities for one lane."""
    values: deque = field(default_factory=lambda: deque(maxlen=BASELINE_WINDOWS))

    def ready(self) -> bool:
        return len(self.values) >= MIN_BASELINE

    def z(self, x: float, mad_floor: float = MAD_FLOOR) -> float:
        return robust_z(x, self.values, mad_floor) if self.ready() else 0.0

    def mean(self) -> float | None:
        return round(sum(self.values) / len(self.values), 4) if self.values else None

    def learn(self, x: float) -> None:
        self.values.append(x)


@dataclass
class Alert:
    key: str
    intersection_id: str
    lane_id: str | None
    camera_id: str | None
    type: str
    rule: str
    severity: str
    detected_at: float
    details: dict

    def as_dict(self, iso) -> dict:
        return {"key": self.key, "intersectionId": self.intersection_id, "laneId": self.lane_id, "cameraId": self.camera_id,
                "type": self.type, "rule": self.rule, "severity": self.severity, "detectedAt": iso(self.detected_at),
                "details": self.details}


class AnomalyDetector:
    """One detector per camera (or per simulated junction). Feed one sample per lane per second with `add`, call `tick`
    every second; it closes windows every WINDOW_S and returns new or upgraded alerts."""

    def __init__(self, intersection_id: str, camera_id: str | None, lanes: dict[str, dict], z_threshold: float = Z_THRESHOLD,
                 phase_aware: bool = False, mad_floor: float | None = None):
        self.intersection_id = intersection_id
        self.camera_id = camera_id
        self.lanes = lanes                                   # lane id -> {"capacity": vehicles, "lengthM"|"lengthPx": ...}
        self.z_threshold = z_threshold
        self.windows = {l: LaneWindows() for l in lanes}
        self.phase_aware = phase_aware
        self.mad_floor = {l: mad_floor or 1 / cfg.get("capacity", 8) for l, cfg in lanes.items()}   # default: one vehicle
        self.baselines = {l: {True: Baseline(), False: Baseline()} for l in lanes}   # keyed by "mostly green"
        self.history = {l: deque(maxlen=LOW_SPEED_WINDOWS) for l in lanes}
        self.high_z = defaultdict(int)
        self.no_frames = 0
        self.active: dict[tuple[str | None, str], Alert] = {}  # (lane, type) -> alert
        self.quiet = defaultdict(int)
        self.seconds = 0
        self.seq = 0
        self.last_z: dict[str, float] = {}
        self.breakdowns_seen: set = set()

    # --- inputs ------------------------------------------------------------------------------------------------
    def add(self, lane_id: str, density: float, queue: int, speed: float | None = None, frame: bool = True,
            green: bool = False) -> None:
        self.windows[lane_id].add(density, queue, speed, frame, green)

    # --- alert bookkeeping --------------------------------------------------------------------------------------
    def _raise(self, out: list, now: float, lane: str | None, type_: str, rule: str, severity: str, **details) -> None:
        cur = self.active.get((lane, type_))
        if cur and SEVERITY_RANK[severity] <= SEVERITY_RANK[cur.severity]:
            return
        if cur:                                               # upgrade the existing alert (same key)
            cur.severity, cur.rule, cur.details = severity, rule, {**cur.details, **details}
            out.append(cur)
            return
        self.seq += 1
        a = Alert(f"{self.camera_id or self.intersection_id}-{int(now)}-{self.seq}", self.intersection_id, lane,
                  self.camera_id, type_, rule, severity, now, details)
        self.active[(lane, type_)] = a
        out.append(a)

    def _settle(self, firing: set) -> None:
        """Forgets alerts whose condition has been quiet for 5 minutes (operators resolve them in the alert centre)."""
        for k in list(self.active):
            if k in firing:
                self.quiet[k] = 0
                continue
            self.quiet[k] += 1
            if self.quiet[k] >= FORGET_AFTER_CLEAR_WINDOWS:
                del self.active[k]
                del self.quiet[k]

    # --- windows ------------------------------------------------------------------------------------------------
    def tick(self, now: float, tracks: list[dict] | None = None) -> list[Alert]:
        """Advance one second. `tracks`: [{laneId, stationaryS, toStopLine, gapAhead, metric, awayPx, lengthPx}] for the
        breakdown and wrong-way rules."""
        out: list[Alert] = []
        self.seconds += 1
        if tracks and not self.no_frames >= 2:
            self._breakdowns(out, now, tracks)
            self._wrong_way(out, now, tracks)
        if self.seconds % WINDOW_S == 0:
            self._close_windows(out, now)
        return out

    def _breakdowns(self, out, now, tracks) -> None:
        for t in tracks:
            lane = self.lanes.get(t["laneId"])
            if lane is None or t["stationaryS"] < BREAKDOWN_STATIONARY_S:
                continue
            if t.get("metric", True):
                stop_min, gap_min = BREAKDOWN_STOPLINE_M, BREAKDOWN_GAP_M
            else:                                             # image-relative fallback for uncalibrated cameras
                length = lane.get("lengthPx", 0)
                stop_min, gap_min = BREAKDOWN_STOPLINE_SHARE * length, BREAKDOWN_GAP_SHARE * length
            if t["toStopLine"] > stop_min and t["gapAhead"] > gap_min:
                self.breakdowns_seen.add((t["laneId"], "BREAKDOWN"))
                self._raise(out, now, t["laneId"], "BREAKDOWN", "stationary_vehicle", "HIGH",
                            stationaryS=round(t["stationaryS"]), toStopLine=round(t["toStopLine"], 1))

    def _wrong_way(self, out, now, tracks) -> None:
        for t in tracks:
            lane = self.lanes.get(t["laneId"])
            length = t.get("lengthPx") or (lane or {}).get("lengthPx", 0)
            if lane is None or not length or t.get("awayPx", 0) < WRONG_WAY_SHARE * length:
                continue
            self.breakdowns_seen.add((t["laneId"], "WRONG_WAY"))
            self._raise(out, now, t["laneId"], "WRONG_WAY", "moving_away_from_stop_line", "HIGH",
                        trackId=t.get("trackId"), awayPx=round(t["awayPx"]))

    def _close_windows(self, out, now) -> None:
        windows = {l: w.close() for l, w in self.windows.items()}
        firing: set = set()
        if all(w.frames == 0 for w in windows.values()):
            self.no_frames += 1
        else:
            self.no_frames = 0
        if self.no_frames >= 2:                               # dropout: report data quality, suspend the rest
            self._raise(out, now, None, "DATA_QUALITY", "no_frames", "MEDIUM", windowsWithoutFrames=self.no_frames)
            firing.add((None, "DATA_QUALITY"))
            self.breakdowns_seen = set()
            self._settle(firing)
            return
        for lane, w in windows.items():
            b = self.baselines[lane][self.phase_aware and w.green_share >= 0.5]
            z = b.z(w.density, self.mad_floor[lane])
            self.last_z[lane] = round(z, 2)
            anomalous = z > self.z_threshold
            self.high_z[lane] = self.high_z[lane] + 1 if anomalous else 0
            if self.high_z[lane] >= 2:
                self._raise(out, now, lane, "CONGESTION", "robust_z", "MEDIUM", z=round(z, 2), density=w.density,
                            baselineMedian=round(statistics.median(b.values), 3))
                firing.add((lane, "CONGESTION"))
            hist = self.history[lane]
            hist.append(w)
            cap = self.lanes[lane].get("capacity", 8)
            recent = list(hist)[-QUEUE_RISE_WINDOWS:]
            if (len(recent) == QUEUE_RISE_WINDOWS and all(b2.queue > a2.queue for a2, b2 in zip(recent, recent[1:]))
                    and w.queue > QUEUE_CAPACITY_SHARE * cap):
                self._raise(out, now, lane, "CONGESTION", "queue_growth", "HIGH", queue=w.queue)
                firing.add((lane, "CONGESTION"))
            if (len(hist) == LOW_SPEED_WINDOWS and all(x.speed is not None and x.speed < LOW_SPEED_MS and x.green_share > 0.5
                                                         for x in hist)):
                self._raise(out, now, lane, "ACCIDENT", "low_speed_persistence", "HIGH", meanSpeed=w.speed)
                firing.add((lane, "ACCIDENT"))
            if not anomalous and not any(k[0] == lane for k in self.active):
                b.learn(w.density)                            # never learn from anomalies
        firing |= self.breakdowns_seen                         # breakdowns observed during this window
        self.breakdowns_seen = set()
        self._settle(firing)

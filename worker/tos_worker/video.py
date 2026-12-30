"""Video input (S2-3): RTSP stream or recorded clip, sampled to the configured FPS, with a bounded frame buffer.

The reader thread keeps only the newest frames (queue of 2). When inference is slower than the camera, old frames
are dropped instead of building up delay; dropped frames are counted so the benchmark can report them (VD-03).
"""
from __future__ import annotations

import threading
import time
from collections import deque
from dataclasses import dataclass


@dataclass
class Frame:
    index: int        # frame number in the source
    ts: float         # capture time (time.time())
    image: object     # BGR numpy array


class LatestFrameBuffer:
    """Thread-safe buffer that holds at most `maxlen` frames and drops the oldest when full."""

    def __init__(self, maxlen: int = 2):
        self._q: deque[Frame] = deque(maxlen=maxlen)
        self._cv = threading.Condition()
        self.dropped = 0
        self.closed = False

    def put(self, frame: Frame) -> None:
        with self._cv:
            if len(self._q) == self._q.maxlen:
                self.dropped += 1
            self._q.append(frame)
            self._cv.notify()

    def get(self, timeout: float | None = None) -> Frame | None:
        with self._cv:
            if not self._q and not self.closed:
                self._cv.wait(timeout)
            return self._q.popleft() if self._q else None

    def close(self) -> None:
        with self._cv:
            self.closed = True
            self._cv.notify_all()

    def __len__(self) -> int:
        return len(self._q)


def sample_step(source_fps: float, sample_fps: float) -> int:
    """Keep every n-th frame so that roughly `sample_fps` frames per second are processed."""
    if not source_fps or source_fps <= 0 or sample_fps <= 0:
        return 1
    return max(1, round(source_fps / sample_fps))


RECONNECT_MIN_S = 1.0
RECONNECT_MAX_S = 8.0   # NFR-06: reconnect within 30 s of the network coming back; retries are never more than 8 s apart


def is_stream(uri: str) -> bool:
    return uri.lower().startswith(("rtsp://", "rtsps://", "http://", "https://"))


class VideoSource:
    """Reads a clip or RTSP stream on a background thread into a LatestFrameBuffer.

    `loop=True` restarts a recorded clip at the end (demo mode). `realtime=True` paces a clip at its native FPS so it
    behaves like a live camera; RTSP streams are naturally real time. A stream that stops delivering frames is
    reopened with back-off (1 s doubling to 8 s) until it comes back (S3-6, NFR-06); a clip simply ends.
    """

    def __init__(self, uri: str, sample_fps: float = 10, buffer_size: int = 2, loop: bool = False, realtime: bool = True,
                 capture_factory=None, stream: bool | None = None):
        self.uri = uri
        self.sample_fps = sample_fps
        self.loop = loop
        self.stream = is_stream(uri) if stream is None else stream
        self.realtime = realtime and not self.stream
        self.buffer = LatestFrameBuffer(buffer_size)
        self.source_fps = 0.0
        self.last_frame_at: float | None = None
        self.connected = False
        self.disconnects = 0
        self.reconnects = 0
        self.reconnect_delays: list[float] = []   # seconds from the first failed retry to frames flowing again
        self._capture_factory = capture_factory
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> "VideoSource":
        self._thread = threading.Thread(target=self._run, name=f"video:{self.uri}", daemon=True)
        self._thread.start()
        return self

    def set_sample_fps(self, fps: float) -> None:
        """Changes the sampling rate while running (adaptive sampling, VD-03)."""
        self.sample_fps = fps

    def stop(self) -> None:
        self._stop.set()
        self.buffer.close()
        if self._thread:
            self._thread.join(timeout=5)

    def _open(self):
        if self._capture_factory:
            return self._capture_factory(self.uri)
        import cv2

        return cv2.VideoCapture(self.uri)

    def _run(self) -> None:
        index = 0
        backoff = RECONNECT_MIN_S
        lost_at: float | None = None
        try:
            while not self._stop.is_set():
                cap = self._open()
                if not cap.isOpened():
                    cap.release()
                    if not self.stream:
                        break                      # a missing file will not appear by retrying
                    lost_at = lost_at or time.monotonic()
                    self._stop.wait(backoff)
                    backoff = min(RECONNECT_MAX_S, backoff * 2)
                    continue
                self.source_fps = cap.get(5) or 25.0     # 5 = cv2.CAP_PROP_FPS
                started, start_index = time.monotonic(), index
                ended = self._read_loop(cap, started, start_index, lost_at, index)
                index = ended["index"]
                cap.release()
                self.connected = False
                if ended["finished"]:
                    break
                self.disconnects += 1
                lost_at, backoff = time.monotonic(), RECONNECT_MIN_S
        finally:
            self.buffer.close()

    def _read_loop(self, cap, started: float, start_index: int, lost_at: float | None, index: int) -> dict:
        """Reads until the stream fails (returns finished=False) or the clip ends / stop is requested."""
        while not self._stop.is_set():
            ok, image = cap.read()
            if not ok:
                if not self.stream and self.loop:
                    cap.set(1, 0)                        # 1 = cv2.CAP_PROP_POS_FRAMES
                    continue
                return {"finished": not self.stream, "index": index}
            if not self.connected:
                self.connected = True
                if lost_at is not None:
                    self.reconnects += 1
                    self.reconnect_delays.append(round(time.monotonic() - lost_at, 2))
                    lost_at = None
            index += 1
            if self.realtime:
                delay = started + (index - start_index) / self.source_fps - time.monotonic()
                if delay > 0:
                    time.sleep(delay)
            if index % sample_step(self.source_fps, self.sample_fps):
                continue
            self.last_frame_at = time.time()
            self.buffer.put(Frame(index, self.last_frame_at, image))
        return {"finished": True, "index": index}

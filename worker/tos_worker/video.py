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


class VideoSource:
    """Reads a clip or RTSP stream on a background thread into a LatestFrameBuffer.

    `loop=True` restarts a recorded clip at the end (demo mode). `realtime=True` paces a clip at its native FPS so it
    behaves like a live camera; RTSP streams are naturally real time.
    """

    def __init__(self, uri: str, sample_fps: float = 10, buffer_size: int = 2, loop: bool = False, realtime: bool = True):
        self.uri = uri
        self.sample_fps = sample_fps
        self.loop = loop
        self.realtime = realtime and not uri.lower().startswith(("rtsp://", "rtsps://"))
        self.buffer = LatestFrameBuffer(buffer_size)
        self.source_fps = 0.0
        self.last_frame_at: float | None = None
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

    def _run(self) -> None:
        import cv2

        cap = cv2.VideoCapture(self.uri)
        self.source_fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
        index = 0
        started = time.monotonic()
        try:
            while not self._stop.is_set():
                ok, image = cap.read()
                if not ok:
                    if self.loop and not self.uri.lower().startswith("rtsp"):
                        cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                        continue
                    break
                index += 1
                if self.realtime:
                    delay = started + index / self.source_fps - time.monotonic()
                    if delay > 0:
                        time.sleep(delay)
                if index % sample_step(self.source_fps, self.sample_fps):
                    continue
                self.last_frame_at = time.time()
                self.buffer.put(Frame(index, self.last_frame_at, image))
        finally:
            cap.release()
            self.buffer.close()

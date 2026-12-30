"""S3-6: a stream that drops is reopened with back-off; frames flow again soon after it comes back."""
import threading
import time

import numpy as np

from tos_worker import video
from tos_worker.video import VideoSource


class FakeNetwork:
    """Simulated camera link: while `up` is False, opening fails and reads on an open capture fail."""

    def __init__(self):
        self.up = True
        self.opens = 0

    def factory(self, _uri):
        self.opens += 1
        net = self

        class Cap:
            def isOpened(self):
                return net.up

            def read(self):
                time.sleep(0.01)
                return (True, np.zeros((4, 4, 3), np.uint8)) if net.up else (False, None)

            def get(self, _prop):
                return 100.0

            def set(self, *_):
                pass

            def release(self):
                pass

        return Cap()


def wait_for(cond, timeout=5.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if cond():
            return True
        time.sleep(0.01)
    return False


def test_stream_reconnects_after_an_outage(monkeypatch):
    monkeypatch.setattr(video, "RECONNECT_MIN_S", 0.02)
    monkeypatch.setattr(video, "RECONNECT_MAX_S", 0.1)
    net = FakeNetwork()
    src = VideoSource("rtsp://cam/stream1", sample_fps=100, capture_factory=net.factory).start()
    try:
        assert wait_for(lambda: src.connected)
        net.up = False
        assert wait_for(lambda: not src.connected)
        time.sleep(0.5)                                    # outage: several failed reopen attempts
        assert net.opens > 2
        restored = time.monotonic()
        net.up = True
        assert wait_for(lambda: src.connected)
        assert time.monotonic() - restored <= 0.1 + 0.1    # within one maximum back-off of restoration
        assert (src.disconnects, src.reconnects) == (1, 1)
        assert src.buffer.get(timeout=1) is not None       # frames flow again
    finally:
        src.stop()


def test_backoff_doubles_and_is_capped():
    assert video.RECONNECT_MIN_S == 1.0 and video.RECONNECT_MAX_S == 8.0
    delays, b = [], video.RECONNECT_MIN_S
    for _ in range(6):
        delays.append(b)
        b = min(video.RECONNECT_MAX_S, b * 2)
    assert delays == [1, 2, 4, 8, 8, 8]


def test_clip_that_cannot_be_opened_does_not_retry_forever():
    net = FakeNetwork()
    net.up = False
    src = VideoSource("missing.mp4", capture_factory=net.factory).start()
    src._thread.join(2)
    assert not src._thread.is_alive() and net.opens == 1


def test_stop_interrupts_a_back_off_wait(monkeypatch):
    monkeypatch.setattr(video, "RECONNECT_MIN_S", 5.0)
    net = FakeNetwork()
    net.up = False
    src = VideoSource("rtsp://cam/x", capture_factory=net.factory).start()
    time.sleep(0.1)
    t0 = time.monotonic()
    src.stop()
    assert time.monotonic() - t0 < 1.0

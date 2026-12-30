"""TID11 (NFR-06): 20 network interruptions of 10-120 s; every reconnection within 30 s of restoration.

Time is scaled 1:100 so the test runs in CI: outages 0.10-1.20 s, back-off 0.01-0.08 s (1-8 s real), limit 0.30 s.
"""
import random
import time

from tos_worker import video
from tos_worker.video import VideoSource
from test_reconnect import FakeNetwork, wait_for

SCALE = 100


def test_twenty_interruptions_each_reconnect_within_30_s(monkeypatch):
    monkeypatch.setattr(video, "RECONNECT_MIN_S", 1.0 / SCALE)
    monkeypatch.setattr(video, "RECONNECT_MAX_S", 8.0 / SCALE)
    rng = random.Random(11)
    net = FakeNetwork()
    src = VideoSource("rtsp://cam/stream1", sample_fps=100, capture_factory=net.factory).start()
    after_restore = []
    try:
        assert wait_for(lambda: src.connected)
        for _ in range(20):
            net.up = False
            assert wait_for(lambda: not src.connected)              # status goes OFFLINE during the outage
            time.sleep(rng.uniform(10, 120) / SCALE)
            restored = time.monotonic()
            net.up = True
            assert wait_for(lambda: src.connected, timeout=2)       # and ACTIVE again afterwards
            after_restore.append((time.monotonic() - restored) * SCALE)
    finally:
        src.stop()
    assert src.disconnects == 20 and src.reconnects == 20
    assert max(after_restore) <= 30, after_restore                  # seconds, real-time equivalent

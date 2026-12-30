"""TID7 (worker side): over a simulated 2-minute run the worker sends no per-frame messages and stays within the
write budget: live state at most once per uplink interval and only on change, one snapshot per window."""
import json

import httpx
import pytest

from tos_worker.detector import Detection
from tos_worker.lanes import LaneTracker
from tos_worker.summary import WindowAggregator
from tos_worker.uplink import Uplink

LANES = [{"id": "N1", "polygon": [[0, 0], [400, 0], [400, 400], [0, 400]], "capacity": 8}]


def simulate(uplink_s, snapshot_s, seconds=120, fps=10):
    bodies = []
    transport = httpx.MockTransport(lambda r: (bodies.append(json.loads(r.content)), httpx.Response(200, json={}))[1])
    up = Uplink("http://api.test/api", "tok", "site-1", snapshot_s, client=httpx.Client(transport=transport))
    up.want_config = False
    tracker, agg = LaneTracker(LANES), WindowAggregator("INT-001", ["N1"])
    last_uplink = last_snapshot = 0.0
    for i in range(seconds * fps):
        t = i / fps
        n = 2 + (i // (fps * 7)) % 4            # traffic level changes every 7 s
        dets = [Detection(k, "car", 0.9, (k * 50, 100, k * 50 + 40, 150)) for k in range(n)]
        tracker.update(dets, t)
        agg.add(tracker.metrics(t), dets)
        if t - last_uplink >= uplink_s:
            state = agg.state(t, heartbeat_s=30)
            if state:
                up.submit(state=state)
            last_uplink = t
        if t - last_snapshot >= snapshot_s:
            up.submit(snapshot=agg.snapshot(t, tracker.drain_seen()))
            last_snapshot = t
        up.send_once()
    return bodies


@pytest.mark.parametrize("uplink_s, snapshot_s, max_states, snapshots", [
    (5, 60, 24, 1),     # Spark plan defaults (2 minutes -> snapshots at 60 s; 120 s is the end of the run)
    (2, 10, 60, 11),    # Version 6.1 intervals
])
def test_no_per_frame_messages_and_budget_respected(uplink_s, snapshot_s, max_states, snapshots):
    bodies = simulate(uplink_s, snapshot_s)
    states = [b for b in bodies if b["state"]]
    snaps = [s for b in bodies for s in b["snapshots"]]
    assert len(bodies) < 1200 / 10                      # far fewer messages than the 1,200 processed frames
    assert 0 < len(states) <= max_states
    assert len(snaps) == snapshots
    assert [s["seq"] for s in snaps] == list(range(1, snapshots + 1))

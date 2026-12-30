import json

import httpx

from tos_worker.detector import Detection
from tos_worker.summary import WindowAggregator, class_key
from tos_worker.uplink import BACKOFF_MAX_S, Uplink


def lanes(density=0.5, count=3, queue=1):
    return {"N1": {"count": count, "weighted": float(count), "density": density, "queue": queue, "colour": "amber",
                   "meanSpeed": None, "metric": False}}


def test_class_key_matches_data_model():
    assert class_key("auto rickshaw") == "autoRickshaw"
    assert class_key("car") == "car"


def test_state_is_sent_only_on_change_or_heartbeat():
    agg = WindowAggregator("INT-001", ["N1"])
    agg.add(lanes(0.5), [])
    assert agg.state(0, heartbeat_s=30) is not None          # first state always goes
    agg.add(lanes(0.51), [])
    assert agg.state(5, heartbeat_s=30) is None              # below 0.02 change
    agg.add(lanes(0.55), [])
    assert agg.state(10, heartbeat_s=30)["lanes"]["N1"]["density"] == 0.55
    agg.add(lanes(0.55), [])
    assert agg.state(15, heartbeat_s=30) is None
    assert agg.state(40, heartbeat_s=30) is not None         # heartbeat


def test_snapshot_totals_and_unique_class_counts():
    agg = WindowAggregator("INT-001", ["N1", "E1"])
    dets = [Detection(1, "car", 0.9, (0, 0, 1, 1)), Detection(2, "auto rickshaw", 0.8, (0, 0, 1, 1)),
            Detection(3, "ambulance", 0.9, (0, 0, 1, 1))]
    for d, q in ((0.2, 0), (0.6, 3)):
        agg.add(lanes(d, queue=q), dets)
    snap = agg.snapshot(60, {"N1": 2, "E1": 0})
    assert snap["lanes"]["N1"] == {"count": 2, "avgDensity": 0.4, "maxQueue": 3}
    assert snap["lanes"]["E1"]["count"] == 0
    assert snap["classCounts"] == {"car": 1, "autoRickshaw": 1}   # emergency vehicles handled by EV-01
    assert snap["vehicles"] == 2
    assert agg.samples == 0                                       # window reset


class FakeServer:
    def __init__(self, fail_first=0):
        self.fail_first = fail_first
        self.requests = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        self.requests.append((request.headers.get("authorization"), body))
        if len(self.requests) <= self.fail_first:
            return httpx.Response(503)
        return httpx.Response(200, json={"ok": True, "cameras": []})


def make(server, sleeps):
    return Uplink("http://api.test/api", "tok", "site-1", snapshot_interval_s=60,
                  client=httpx.Client(transport=httpx.MockTransport(server)), sleep=sleeps.append)


def test_sends_with_worker_token_and_increasing_sequence():
    server, sleeps = FakeServer(), []
    up = make(server, sleeps)
    up.submit(state={"intersectionId": "INT-001", "lanes": {}}, want_config=True)
    assert up.send_once()
    up.submit(snapshot={"intersectionId": "INT-001"})
    assert up.send_once()
    (auth1, b1), (_, b2) = server.requests
    assert auth1 == "Bearer tok"
    assert (b1["seq"], b2["seq"]) == (1, 2)
    assert b1["state"]["seq"] == 1 and b1["wantConfig"] is True
    assert b2["state"] is None and b2["snapshots"][0]["seq"] == 1 and b2["wantConfig"] is False


def test_retries_with_backoff_and_keeps_buffered_snapshots():
    server, sleeps = FakeServer(fail_first=3), []
    up = make(server, sleeps)
    up.submit(snapshot={"n": 1})
    up.submit(snapshot={"n": 2})
    up.submit(state={"intersectionId": "INT-001", "v": "old"})
    for _ in range(3):
        assert not up.send_once()
        sleeps.append(up.backoff_s())
    assert sleeps == [1.0, 2.0, 4.0]
    up.submit(state={"intersectionId": "INT-001", "v": "new"})   # only the newest state is kept
    assert up.send_once()
    body = server.requests[-1][1]
    assert body["state"]["v"] == "new"
    assert [s["n"] for s in body["snapshots"]] == [1, 2]
    assert not up.snapshots and up.pending_state is None


def test_backoff_is_capped_at_30_seconds():
    up = make(FakeServer(), [])
    up.failures = 20
    assert up.backoff_s() == BACKOFF_MAX_S


def test_newer_state_submitted_during_send_is_not_lost():
    server, sleeps = FakeServer(), []
    up = make(server, sleeps)
    up.submit(state={"v": 1})
    payload = up._next_payload()
    up.submit(state={"v": 2})          # arrives while the first message is in flight
    up._acknowledge(payload)
    assert up.pending_state == {"v": 2}


def test_nothing_pending_sends_nothing():
    server = FakeServer()
    up = make(server, [])
    up.want_config = False
    assert up.send_once() and server.requests == []


def test_previews_are_sent_once_newest_only_and_polls_go_out_when_idle():
    server = FakeServer()
    up = make(server, [])
    up.want_config = False
    up.submit(preview={"cameraId": "CAM-001-N", "jpeg": "old"})
    up.submit(preview={"cameraId": "CAM-001-N", "jpeg": "new"})
    assert up.send_once()
    assert [p["jpeg"] for p in server.requests[-1][1]["previews"]] == ["new"]
    assert up.send_once() and len(server.requests) == 1           # nothing pending, no poll
    assert up.send_once(poll=True) and len(server.requests) == 2  # poll asks for preview requests
    assert server.requests[-1][1]["previews"] == []


def test_signal_events_are_sent_in_order_and_kept_until_acknowledged():
    server, sleeps = FakeServer(fail_first=1), []
    up = make(server, sleeps)
    up.want_config = False
    for seq in (1, 2, 3):
        up.submit(signal={"intersectionId": "INT-001", "seq": seq})
    assert not up.send_once()                       # backend down: nothing is lost
    assert len(up.pending_signals) == 3
    assert up.send_once()
    assert [e["seq"] for e in server.requests[-1][1]["signals"]] == [1, 2, 3]
    assert not up.pending_signals

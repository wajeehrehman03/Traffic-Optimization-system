"""Worker uplink (S2-7): POST /api/traffic/ingest over outbound HTTPS with the worker token.

Runs on its own thread so a slow network never stalls inference. Only the newest live state is kept; snapshots are
buffered for up to 10 minutes while the backend is unreachable. Retries back off from 1 s to 30 s. After reconnecting
the latest state goes first, then buffered snapshots. Every message and snapshot carries a sequence number so the
backend can ignore duplicates. The response carries configuration (registered cameras) and, later, commands.
"""
from __future__ import annotations

import os
import threading
import time
import uuid
from collections import deque

import httpx

BACKOFF_MIN_S = 1.0
BACKOFF_MAX_S = 30.0
BUFFER_SECONDS = 600
# A lightweight message at least this often, so preview requests reach the worker quickly (each poll costs a read).
POLL_INTERVAL_S = float(os.environ.get("POLL_INTERVAL_S", "5"))


class Uplink:
    def __init__(self, base_url: str, token: str, worker_id: str, snapshot_interval_s: float = 60,
                 client: httpx.Client | None = None, sleep=time.sleep, on_response=None,
                 intersection_ids: list[str] | None = None):
        self.url = base_url.rstrip("/") + "/traffic/ingest"
        self.worker_id = worker_id
        self.intersection_ids = intersection_ids or []   # commands are delivered for these (DM-03)
        self.boot_id = uuid.uuid4().hex[:12]  # sequence numbers restart with each run
        self.client = client or httpx.Client(timeout=10)
        self.headers = {"Authorization": f"Bearer {token}"}
        self.sleep = sleep
        self.on_response = on_response or (lambda body: None)
        self.seq = 0
        self.snap_seq = 0
        self.pending_state: dict | None = None
        self.pending_cameras: dict[str, dict] = {}
        self.pending_previews: dict[str, dict] = {}   # newest frame per camera only (never buffered)
        self.pending_signals: deque[dict] = deque(maxlen=500)   # every phase change must reach the audit log
        self.pending_results: list[dict] = []                   # outcomes of commands received from the backend
        self.pending_emergencies: list[dict] = []               # confirmed emergency vehicles (EV-01)
        self.pending_emergency_updates: list[dict] = []         # corridor status: ACTIVE / RELEASED
        self.pending_anomalies: list[dict] = []                 # anomaly alerts (AD-01)
        self.last_sent_at = 0.0
        self.snapshots: deque[dict] = deque(maxlen=max(1, int(BUFFER_SECONDS / max(snapshot_interval_s, 1))))
        self.want_config = True
        self.failures = 0
        self.sent = 0
        self._inflight_state: dict | None = None
        self._lock = threading.Lock()
        self._wake = threading.Event()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    # Producer side (inference thread) -------------------------------------------------------------------------
    def submit(self, state: dict | None = None, snapshot: dict | None = None, cameras: list[dict] | None = None,
               want_config: bool = False, preview: dict | None = None, signal: dict | None = None,
               command_result: dict | None = None, emergency: dict | None = None,
               emergency_update: dict | None = None, anomaly: dict | None = None) -> None:
        with self._lock:
            if state is not None:
                self.pending_state = state
            if snapshot is not None:
                self.snap_seq += 1
                self.snapshots.append({**snapshot, "seq": self.snap_seq})
            for c in cameras or []:
                self.pending_cameras[c["id"]] = c
            if preview is not None:
                self.pending_previews[preview["cameraId"]] = preview
            if signal is not None:
                self.pending_signals.append(signal)
            if command_result is not None:
                self.pending_results.append(command_result)
            if emergency is not None:
                self.pending_emergencies.append(emergency)
            if emergency_update is not None:
                self.pending_emergency_updates.append(emergency_update)
            if anomaly is not None:
                self.pending_anomalies.append(anomaly)
            self.want_config = self.want_config or want_config
        self._wake.set()

    # Sender side ----------------------------------------------------------------------------------------------
    def _next_payload(self, poll: bool = False) -> dict | None:
        with self._lock:
            idle = (self.pending_state is None and not self.snapshots and not self.pending_cameras
                    and not self.pending_previews and not self.pending_signals and not self.pending_results
                    and not self.pending_emergencies and not self.pending_emergency_updates and not self.pending_anomalies
                    and not self.want_config)
            if idle and not poll:
                return None
            self.seq += 1
            self._inflight_state = self.pending_state
            return {
                "workerId": self.worker_id,
                "bootId": self.boot_id,
                "seq": self.seq,
                "state": {**self.pending_state, "seq": self.seq} if self.pending_state else None,
                "snapshots": list(self.snapshots)[:12],   # oldest first, bounded request size
                "cameras": list(self.pending_cameras.values()),
                "previews": list(self.pending_previews.values()),
                "signals": list(self.pending_signals)[:20],
                "commandResults": list(self.pending_results)[:20],
                "emergencies": list(self.pending_emergencies)[:10],
                "emergencyUpdates": list(self.pending_emergency_updates)[:10],
                "anomalies": list(self.pending_anomalies)[:20],
                "intersectionIds": self.intersection_ids,
                "wantConfig": self.want_config,
            }

    def _acknowledge(self, payload: dict) -> None:
        with self._lock:
            if payload["state"] is not None and self.pending_state is not None and \
                    {**self.pending_state, "seq": payload["seq"]} == payload["state"]:
                self.pending_state = None
            sent_seqs = {s["seq"] for s in payload["snapshots"]}
            self.snapshots = deque((s for s in self.snapshots if s["seq"] not in sent_seqs), maxlen=self.snapshots.maxlen)
            for c in payload["cameras"]:
                if self.pending_cameras.get(c["id"]) == c:
                    del self.pending_cameras[c["id"]]
            self.pending_results = [r for r in self.pending_results if r not in payload["commandResults"]]
            self.pending_emergencies = [e for e in self.pending_emergencies if e not in payload["emergencies"]]
            self.pending_emergency_updates = [u for u in self.pending_emergency_updates
                                              if u not in payload["emergencyUpdates"]]
            self.pending_anomalies = [a for a in self.pending_anomalies if a not in payload["anomalies"]]
            sent = {(e["intersectionId"], e["seq"]) for e in payload["signals"]}
            self.pending_signals = deque((e for e in self.pending_signals if (e["intersectionId"], e["seq"]) not in sent),
                                         maxlen=self.pending_signals.maxlen)
            for p in payload["previews"]:
                if self.pending_previews.get(p["cameraId"]) is p:
                    del self.pending_previews[p["cameraId"]]
            if payload["wantConfig"]:
                self.want_config = False

    def send_once(self, poll: bool = False) -> bool:
        """Sends one message if anything is pending (or `poll`). Returns True on success (or nothing to send)."""
        payload = self._next_payload(poll)
        if payload is None:
            return True
        try:
            res = self.client.post(self.url, json=payload, headers=self.headers)
            if res.status_code == 401:
                raise RuntimeError("worker token rejected (401)")
            res.raise_for_status()
        except (httpx.HTTPError, RuntimeError):
            self.failures += 1
            return False
        self.failures = 0
        self.sent += 1
        self.last_sent_at = time.monotonic()
        self._acknowledge(payload)
        self.on_response(res.json())
        return True

    def backoff_s(self) -> float:
        return min(BACKOFF_MAX_S, BACKOFF_MIN_S * 2 ** max(self.failures - 1, 0))

    def run(self) -> None:
        while not self._stop.is_set():
            self._wake.wait(timeout=1.0)
            self._wake.clear()
            poll = time.monotonic() - self.last_sent_at >= POLL_INTERVAL_S
            while not self._stop.is_set():
                if not self.send_once(poll):
                    self.sleep(self.backoff_s())
                    continue
                poll = False
                with self._lock:
                    more = (bool(self.snapshots) or self.pending_state is not None or bool(self.pending_signals)
                            or bool(self.pending_emergencies) or bool(self.pending_emergency_updates)
                            or bool(self.pending_anomalies))
                if not more:
                    break

    def start(self) -> "Uplink":
        self._thread = threading.Thread(target=self.run, name="uplink", daemon=True)
        self._thread.start()
        return self

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()
        if self._thread:
            self._thread.join(timeout=15)
        self.client.close()

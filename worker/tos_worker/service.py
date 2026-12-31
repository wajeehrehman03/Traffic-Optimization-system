"""Long-running worker service for a hosted container (S6-5): the detection pipeline plus a small status page.

Hosting platforms such as Hugging Face Spaces expect an HTTP server, so GET / on PORT (default 7860) returns the
worker's status as JSON. The pipeline restarts automatically if it stops (for example after an unexpected error).
Configuration comes from environment variables (see the Dockerfile); WORKER_TOKEN must be set as a secret.
WORKER_SUMO drives one SUMO junction; WORKER_SUMO_CORRIDOR drives the four-junction corridor (INT-001..INT-004),
which is needed for emergency green corridors (EV-01) - it takes precedence over WORKER_SUMO.
"""
from __future__ import annotations

import json
import logging
import os
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .calibration import load_config
from .config import WorkerConfig

log = logging.getLogger("tos_worker.service")
RESTART_DELAY_S = 15

STATUS: dict = {"state": "starting", "startedAt": time.time(), "runs": 0, "lastStats": None, "lastError": None}


def pipeline_loop() -> None:
    from .__main__ import run

    while True:
        STATUS["runs"] += 1
        STATUS["state"] = "running"
        try:
            STATUS["lastStats"] = run(WorkerConfig(), os.environ["WORKER_SOURCE"],
                                      load_config(os.environ["WORKER_CAMERA_CONFIG"]), True, None,
                                      None if os.environ.get("WORKER_SUMO_CORRIDOR") else (os.environ.get("WORKER_SUMO") or None),
                                      os.environ.get("WORKER_SUMO_CORRIDOR") or None)
            STATUS["state"] = "stopped"
        except SystemExit as exc:            # e.g. WORKER_TOKEN missing: report it, retry later
            STATUS["state"], STATUS["lastError"] = "misconfigured", str(exc)
        except Exception:                    # noqa: BLE001 - keep the service alive and visible
            STATUS["state"], STATUS["lastError"] = "error", traceback.format_exc(limit=3)
            log.exception("pipeline failed")
        time.sleep(RESTART_DELAY_S)


class StatusHandler(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802 - http.server API
        body = json.dumps({**STATUS, "uptimeS": round(time.time() - STATUS["startedAt"])}, default=str).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    threading.Thread(target=pipeline_loop, name="pipeline", daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "7860"))), StatusHandler).serve_forever()


if __name__ == "__main__":
    main()

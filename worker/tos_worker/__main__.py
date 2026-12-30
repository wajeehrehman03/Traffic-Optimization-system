"""Inference worker entry point: video -> YOLOE + ByteTrack -> lanes -> summaries -> uplink.

    python -m tos_worker --source ../tos-media/mixkit-4401-720.mp4 --camera-config config/CAM-001-N.json --loop

The source may be an RTSP address (credentials from the local environment, never sent to the backend) or a clip.
"""
from __future__ import annotations

import argparse
import logging
import os
import signal
import threading
import time

from .annotate import PREVIEW_INTERVAL_S, annotate, encode_jpeg
from .calibration import homography_of, load_config
from .config import CLASS_WEIGHTS, WorkerConfig
from .detector import YoloeDetector
from .anomaly import AnomalyDetector
from .emergency import EmergencyConfirmer
from .corridor_service import DEFAULT_MAP, SumoNetworkService
from .lanes import LaneTracker
from .pacing import AdaptiveSampler
from .summary import WindowAggregator, iso
from .uplink import Uplink
from .video import VideoSource

log = logging.getLogger("tos_worker")
CAMERA_OFFLINE_AFTER_S = 10.0
CAMERA_HEARTBEAT_S = float(os.environ.get("CAMERA_HEARTBEAT_S", "60"))
WARMUP_FRAMES = 20   # first inferences compile the model; drops before this are reported separately


def run(cfg: WorkerConfig, source: str, camera_cfg: dict, loop: bool, duration_s: float | None,
        sumocfg: str | None = None, corridor_cfg: str | None = None) -> dict:
    if not cfg.worker_token:
        raise SystemExit("WORKER_TOKEN is not set")
    camera_id, intersection_id = camera_cfg["cameraId"], camera_cfg["intersectionId"]
    detector = YoloeDetector(cfg.model_path, cfg.device, cfg.imgsz, prompt_set=cfg.prompt_set,
                             class_thresholds=cfg.class_thresholds)
    lanes = LaneTracker(camera_cfg["lanes"], homography_of(camera_cfg), weights=CLASS_WEIGHTS)
    agg = WindowAggregator(intersection_id, [l["id"] for l in camera_cfg["lanes"]])
    previewing: set[str] = set()
    confirmer = EmergencyConfirmer()
    anomalies = AnomalyDetector(intersection_id, camera_id, {l.id: {"capacity": l.capacity or 8, "lengthPx": l.length_px}
                                                             for l in lanes.lanes})
    stop_lines = {l["id"]: l["stopLine"] for l in camera_cfg["lanes"] if l.get("stopLine")}
    last_second, frame_this_second, latest = int(time.time()), False, {}
    holder: dict = {"settings": {"emergencyThreshold": 0.5, "emergencyFrames": 3}}

    def on_response(body: dict) -> None:
        wanted = set(body.get("previewCameras", []))
        if body.get("settings"):
            holder["settings"].update(body["settings"])   # used by emergency detection (EV-01)
            confirmer.configure(body["settings"].get("emergencyThreshold"), body["settings"].get("emergencyFrames"))
        for limits in body.get("intersections", []):
            if limits["id"] == intersection_id and holder.get("signals"):
                from .signals import GreenLimits
                holder["signals"].set_limits(GreenLimits(limits["minGreenSec"], limits["maxGreenSec"]))
        for cmd in body.get("commands", []):
            if holder.get("network") and cmd["intersectionId"] in holder["network"].map:
                holder["network"].commands.put(cmd)
            elif holder.get("signals") and cmd["intersectionId"] == intersection_id:
                holder["signals"].commands.put(cmd)
            else:
                uplink.submit(command_result={"id": cmd["id"], "status": "FAILED", "detail": "signal service not running"})
        if wanted != previewing:
            log.info("preview requested for %s", sorted(wanted) or "no cameras")
            previewing.clear()
            previewing.update(wanted)

    uplink = Uplink(cfg.api_base_url, cfg.worker_token, cfg.worker_id, cfg.snapshot_interval_s,
                    on_response=on_response,
                    intersection_ids=sorted(DEFAULT_MAP) if corridor_cfg else [intersection_id]).start()
    video = VideoSource(source, cfg.sample_fps, loop=loop).start()
    signals = None
    if corridor_cfg:   # four-junction corridor: adaptive control, overrides and green corridors (EV-01)
        signals = SumoNetworkService(corridor_cfg, on_change=lambda e: uplink.submit(signal=e),
                                     on_status=lambda u: uplink.submit(emergency_update=u))
        signals.on_command_result = lambda result: uplink.submit(command_result=result)
        holder["network"] = signals
        signals.start()
    elif sumocfg:
        from .controller import AdaptivePlan, FixedTimePlan
        from .signals import SumoSignalService
        plan = FixedTimePlan() if os.environ.get("SIGNAL_MODE", "adaptive") == "fixed" else AdaptivePlan()
        signals = SumoSignalService(sumocfg, intersection_id, on_change=lambda e: uplink.submit(signal=e), plan=plan).start()
        signals.on_command_result = lambda result: uplink.submit(command_result=result)
        holder["signals"] = signals
    sampler = AdaptiveSampler(cfg.sample_fps)

    stop = {"flag": False}
    if threading.current_thread() is threading.main_thread():   # the hosted service runs this on a worker thread
        signal.signal(signal.SIGINT, lambda *_: stop.update(flag=True))
    started = last_uplink = last_snapshot = time.time()
    last_preview = 0.0
    cam_status, cam_reported_at, frames, warmup_dropped = None, 0.0, 0, 0
    try:
        while not stop["flag"] and (duration_s is None or time.time() - started < duration_s):
            frame = video.buffer.get(timeout=1.0)
            now = time.time()
            status = "ACTIVE" if video.last_frame_at and now - video.last_frame_at < CAMERA_OFFLINE_AFTER_S else "OFFLINE"
            if status != cam_status or now - cam_reported_at >= CAMERA_HEARTBEAT_S:
                uplink.submit(want_config=True, cameras=[{"id": camera_id, "status": status,
                                        "lastFrameAt": iso(video.last_frame_at) if video.last_frame_at else None}])
                cam_status, cam_reported_at = status, now
            if int(now) != last_second:   # Algorithm 8: one sample per lane per second, also when no frame arrived
                for lane_id in anomalies.lanes:
                    m = latest.get(lane_id, {})
                    anomalies.add(lane_id, m.get("density", 0.0), m.get("queue", 0), m.get("meanSpeed"), frame_this_second)
                for alert in anomalies.tick(now, lanes.breakdown_tracks(now, stop_lines) if frame_this_second else None):
                    uplink.submit(anomaly=alert.as_dict(iso))
                    log.info("anomaly: %s %s on %s", alert.severity, alert.type, alert.lane_id)
                last_second, frame_this_second = int(now), False
            if frame is None:
                if video.buffer.closed:
                    break
                continue
            t0 = time.perf_counter()
            detections = detector.track(frame.image)
            lanes.update(detections, frame.ts)
            latest = lanes.metrics(frame.ts)
            frame_this_second = True
            agg.add(latest, detections)
            for det, conf in confirmer.update(detections):   # Algorithm 3: N consecutive frames per track
                lane = lanes.lane_of(det)
                uplink.submit(emergency={"key": f"{camera_id}-{det.track_id}", "cameraId": camera_id,
                                         "intersectionId": intersection_id,
                                         "approach": camera_cfg.get("approach", camera_id[-1]),
                                         "laneId": lane.id if lane else None, "label": det.cls,
                                         "confidence": conf, "detectedAt": iso(frame.ts)})
                log.info("emergency vehicle confirmed: %s (track %s, %.2f)", det.cls, det.track_id, conf)
            frames += 1
            if frames == WARMUP_FRAMES:
                warmup_dropped = video.buffer.dropped
            new_fps = sampler.observe((time.perf_counter() - t0) * 1000)
            if new_fps is not None:
                video.set_sample_fps(new_fps)
                log.info("sampling rate changed to %.1f FPS (mean processing %.1f ms)", new_fps, sampler.ema_ms)
            if camera_id in previewing and now - last_preview >= PREVIEW_INTERVAL_S:
                uplink.submit(preview={"cameraId": camera_id, "capturedAt": iso(frame.ts), "vehicles": len(detections),
                                       "jpeg": encode_jpeg(annotate(frame.image, detections, camera_cfg["lanes"]))})
                last_preview = now
            if now - last_uplink >= cfg.uplink_interval_s:
                state = agg.state(now, cfg.state_heartbeat_s)
                if state:
                    uplink.submit(state=state)
                last_uplink = now
            if now - last_snapshot >= cfg.snapshot_interval_s:
                uplink.submit(snapshot=agg.snapshot(now, lanes.drain_seen()))
                lanes.prune(now)
                last_snapshot = now
    finally:
        video.stop()
        if signals:
            signals.stop()
        uplink.stop()
    stats = {"frames": frames, "dropped_warmup": warmup_dropped, "dropped_after_warmup": video.buffer.dropped - warmup_dropped,
             "messages": uplink.sent, "failures": uplink.failures,
             "sample_fps": sampler.fps, "rate_changes": sampler.changes, "mean_processing_ms": round(sampler.ema_ms or 0, 1)}
    log.info("stopped: %s", stats)
    return stats


def main(argv=None) -> None:
    p = argparse.ArgumentParser(prog="python -m tos_worker")
    p.add_argument("--source", required=True, help="RTSP address or video file")
    p.add_argument("--camera-config", required=True, help="camera JSON (lanes, calibration)")
    p.add_argument("--loop", action="store_true", help="restart a recorded clip at the end")
    p.add_argument("--duration", type=float, default=None, help="stop after N seconds")
    p.add_argument("--sumo", metavar="SUMOCFG", help="drive this SUMO junction's signals and report phase changes")
    p.add_argument("--sumo-corridor", metavar="SUMOCFG", help="drive the four-junction corridor (INT-001..INT-004 = J1..J4)")
    p.add_argument("-v", "--verbose", action="store_true")
    a = p.parse_args(argv)
    logging.basicConfig(level=logging.DEBUG if a.verbose else logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    print(run(WorkerConfig(), a.source, load_config(a.camera_config), a.loop, a.duration, a.sumo, a.sumo_corridor))


if __name__ == "__main__":
    main()

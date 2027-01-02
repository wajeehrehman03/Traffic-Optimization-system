"""Precomputed detections for the demo videos (KAN-184, VD-02).

Runs the project's pretrained YOLOE detector (OpenVINO export, same prompts as the live worker) with ByteTrack on
every frame of a clip and writes what the model actually found, so the dashboard can draw real boxes over the
prerecorded footage in sync with playback (the browser cannot run the model itself).

    python -m tos_worker.precompute <clip.mp4> [...] --model <openvino dir> --out <dir> [--device intel:gpu]

Output per clip (<name>.detections.json), all coordinates normalised to 0..1000 of the frame size:
    frames[i] = [[track_id, class_index, confidence_pct, x, y, w, h], ...]   one list per video frame
    crossings = [{"frame", "track", "cls"}]   ground point of a track crossing the counting line (downwards or upwards)
    timing    = measured inference per frame on this machine (mean/p95 ms, FPS) - live measurement, not accuracy
Nothing is synthesised: frames where the model found nothing are empty lists.
"""
from __future__ import annotations

import argparse
import json
import statistics
import time
from pathlib import Path

CLASSES = ["car", "motorcycle", "bus", "truck", "auto rickshaw", "ambulance", "fire engine", "police vehicle"]
EMERGENCY = {"ambulance", "fire engine", "police vehicle"}
COUNT_LINE_Y = 0.62          # counting line at 62 % of the frame height (below the horizon on the demo clips)


def normalise(box, width: int, height: int) -> list[int]:
    x1, y1, x2, y2 = box
    return [round(x1 / width * 1000), round(y1 / height * 1000), round((x2 - x1) / width * 1000), round((y2 - y1) / height * 1000)]


def crossings_for(frames: list[list[list[int]]], line: float = COUNT_LINE_Y) -> list[dict]:
    """Track ground points (bottom-centre) that move across the counting line between two frames they appear in."""
    last: dict[int, tuple[int, float]] = {}
    out: list[dict] = []
    y_line = line * 1000
    for i, dets in enumerate(frames):
        for tid, cls, _conf, _x, y, _w, h in dets:
            if tid < 0:
                continue
            ground = y + h
            prev = last.get(tid)
            if prev is not None and (prev[1] - y_line) * (ground - y_line) < 0:
                out.append({"frame": i, "track": tid, "cls": cls})
            last[tid] = (i, ground)
    return out


def summarise(frames: list[list[list[int]]]) -> dict:
    """Per-clip statistics derived from the detections (unique tracks per class, mean confidence, busiest frame)."""
    tracks: dict[int, int] = {}
    confs: list[int] = []
    for dets in frames:
        for tid, cls, conf, *_ in dets:
            confs.append(conf)
            if tid >= 0:
                tracks.setdefault(tid, cls)
    per_class = {c: 0 for c in CLASSES}
    for cls in tracks.values():
        per_class[CLASSES[cls]] += 1
    return {
        "uniqueTracks": len(tracks),
        "tracksPerClass": per_class,
        "meanConfidencePct": round(statistics.fmean(confs), 1) if confs else None,
        "maxVehiclesInFrame": max((len(d) for d in frames), default=0),
        "meanVehiclesPerFrame": round(statistics.fmean(len(d) for d in frames), 2) if frames else 0,
        "emergencyFrames": sum(1 for d in frames if any(CLASSES[c] in EMERGENCY for _, c, *_ in d)),
    }


def process(clip: Path, detector, device: str, model_name: str) -> dict:
    import cv2

    cap = cv2.VideoCapture(str(clip))
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    width, height = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    frames: list[list[list[int]]] = []
    times: list[float] = []
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        t0 = time.perf_counter()
        dets = detector.track(frame)
        times.append((time.perf_counter() - t0) * 1000)
        frames.append([[d.track_id if d.track_id is not None else -1, CLASSES.index(d.cls), round(d.conf * 100), *normalise(d.box, width, height)]
                       for d in dets if d.cls in CLASSES])
    cap.release()
    warm = times[3:] or times                      # first frames include model warm-up
    return {
        "clip": clip.name,
        "width": width, "height": height, "fps": round(fps, 3), "frameCount": len(frames),
        "model": model_name, "device": device, "imgsz": detector.imgsz, "tracker": "ByteTrack",
        "classes": CLASSES, "countLineY": COUNT_LINE_Y,
        "timing": {"meanMs": round(statistics.fmean(warm), 1), "p95Ms": round(sorted(warm)[int(len(warm) * 0.95) - 1], 1),
                   "fps": round(1000 / statistics.fmean(warm), 1), "source": "measured on the precompute machine"},
        "summary": summarise(frames),
        "crossings": crossings_for(frames),
        "frames": frames,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("clips", nargs="+", type=Path)
    ap.add_argument("--model", required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--device", default="intel:gpu")
    ap.add_argument("--imgsz", type=int, default=480)
    ap.add_argument("--conf", type=float, default=0.25)
    args = ap.parse_args()

    from .detector import YoloeDetector

    args.out.mkdir(parents=True, exist_ok=True)
    model_name = Path(args.model).name
    for clip in args.clips:
        detector = YoloeDetector(args.model, device=args.device, imgsz=args.imgsz, conf=args.conf)   # fresh tracker per clip
        result = process(clip, detector, args.device, model_name)
        target = args.out / f"{clip.stem}.detections.json"
        target.write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
        s = result["summary"]
        print(f"{clip.name}: {result['frameCount']} frames, {s['uniqueTracks']} tracks, mean conf {s['meanConfidencePct']}%, "
              f"{len(result['crossings'])} crossings, {result['timing']['meanMs']} ms/frame -> {target.name}")


if __name__ == "__main__":
    main()

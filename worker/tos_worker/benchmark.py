"""Inference benchmark (S2-10, TID9): per-stage latency, end-to-end latency and sustained throughput.

    python -m tos_worker.benchmark --video ../tos-media/mixkit-4401-720.mp4 --device intel:gpu --streams 1 --frames 600

Stages per processed frame: decode (read + skip to the sampled frame), inference (YOLOE + ByteTrack), lanes (lane
assignment and metrics) and summary. End-to-end = capture time to summary ready. Throughput = processed frames per
second over all streams (F_gpu in Version 6.1; here measured on whatever OpenVINO device is used).
Streams run round-robin in one thread with one tracker per stream (as one worker process does), or with
--parallel one thread per stream, so the inference engine can overlap requests from several cameras.
"""
from __future__ import annotations

import argparse
import json
import math
import platform
import statistics
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

# TID9 targets (Version 6.1): mean inference < 50 ms, p95 < 70 ms, >= 50 frames/s with 4 streams, end-to-end < 200 ms.
TARGETS = {"inference_mean_ms": 50.0, "inference_p95_ms": 70.0, "throughput_fps": 50.0, "end_to_end_mean_ms": 200.0}
STAGES = ("decode", "inference", "lanes", "summary", "end_to_end")


def percentile(values: list[float], q: float) -> float:
    """Nearest-rank percentile (q in 0..100)."""
    if not values:
        return 0.0
    s = sorted(values)
    k = max(0, min(len(s) - 1, math.ceil(q / 100 * len(s)) - 1))
    return s[k]


@dataclass
class StageTimer:
    samples: dict[str, list[float]] = field(default_factory=lambda: {s: [] for s in STAGES})

    def add(self, stage: str, ms: float) -> None:
        self.samples[stage].append(ms)

    def summary(self) -> dict[str, dict[str, float]]:
        return {s: {"mean_ms": round(statistics.fmean(v), 2) if v else 0.0, "p95_ms": round(percentile(v, 95), 2),
                    "n": len(v)} for s, v in self.samples.items()}


def check_targets(result: dict) -> dict[str, bool]:
    st = result["stages"]
    return {
        "inference_mean_ms": st["inference"]["mean_ms"] < TARGETS["inference_mean_ms"],
        "inference_p95_ms": st["inference"]["p95_ms"] < TARGETS["inference_p95_ms"],
        "throughput_fps": result["throughput_fps"] >= TARGETS["throughput_fps"],
        "end_to_end_mean_ms": st["end_to_end"]["mean_ms"] < TARGETS["end_to_end_mean_ms"],
    }


def hardware() -> dict:
    info = {"python": platform.python_version(), "os": platform.platform(), "processor": platform.processor()}
    try:
        import openvino as ov

        core = ov.Core()
        info["openvino"] = ov.__version__
        info["devices"] = {d: core.get_property(d, "FULL_DEVICE_NAME") for d in core.available_devices}
    except Exception as exc:  # noqa: BLE001 - informational only
        info["openvino_error"] = str(exc)
    return info


def run(video: str, model: str, device: str, imgsz: int, streams: int, frames: int, warmup: int, sample_fps: float,
        lanes_config: str | None, parallel: bool = False, half: bool = False) -> dict:
    import cv2

    from .calibration import load_config
    from .config import CLASS_WEIGHTS
    from .detector import YoloeDetector
    from .lanes import LaneTracker
    from .summary import WindowAggregator
    from .video import sample_step

    lanes_cfg = load_config(lanes_config)["lanes"] if lanes_config else [
        {"id": "A1", "polygon": [[0, 0], [10000, 0], [10000, 10000], [0, 10000]], "capacity": 20}]
    caps, dets, trackers, aggs = [], [], [], []
    for i in range(streams):
        cap = cv2.VideoCapture(video)
        n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        cap.set(cv2.CAP_PROP_POS_FRAMES, (i * n // max(streams, 1)) if n else 0)   # offset streams in the clip
        caps.append(cap)
        # Comma-separated lists assign devices/models round-robin to streams (e.g. iGPU FP32 + CPU INT8).
        devices, models = device.split(","), model.split(",")
        dets.append(YoloeDetector(models[i % len(models)], devices[i % len(devices)], imgsz, half=half))
        trackers.append(LaneTracker(lanes_cfg, weights=CLASS_WEIGHTS))
        aggs.append(WindowAggregator("INT-BENCH", [l["id"] for l in lanes_cfg]))
    step = sample_step(caps[0].get(cv2.CAP_PROP_FPS) or 25.0, sample_fps)

    timer, processed, started = StageTimer(), 0, None
    total = warmup + frames
    if parallel:
        processed, elapsed = _run_parallel(caps, dets, trackers, aggs, step, warmup, frames, timer)
        started = None
    for k in range(0 if parallel else total * streams):
        s = k % streams
        t0 = time.perf_counter()
        img = None
        for _ in range(step):
            ok, img = caps[s].read()
            if not ok:
                caps[s].set(cv2.CAP_PROP_POS_FRAMES, 0)
                ok, img = caps[s].read()
        t1 = time.perf_counter()
        d = dets[s].track(img)
        t2 = time.perf_counter()
        trackers[s].update(d, t2)
        metrics = trackers[s].metrics(t2)
        t3 = time.perf_counter()
        aggs[s].add(metrics, d)
        aggs[s].state(t3, heartbeat_s=30)
        t4 = time.perf_counter()
        if k < warmup * streams:
            continue
        if started is None:
            started = t0
        processed += 1
        for stage, ms in zip(STAGES, ((t1 - t0), (t2 - t1), (t3 - t2), (t4 - t3), (t4 - t0))):
            timer.add(stage, ms * 1000)
    if not parallel:
        elapsed = time.perf_counter() - (started or time.perf_counter())
    for cap in caps:
        cap.release()
    result = {"video": Path(video).name, "model": ",".join(Path(m).name for m in model.split(",")), "device": device, "imgsz": imgsz,
              "streams": streams, "parallel": parallel, "half": half, "sample_fps": sample_fps, "frames": processed,
              "warmup": warmup,
              "elapsed_s": round(elapsed, 2), "throughput_fps": round(processed / elapsed, 2) if elapsed else 0.0,
              "stages": timer.summary(), "hardware": hardware()}
    result["meets"] = check_targets(result)
    return result


def _run_parallel(caps, dets, trackers, aggs, step, warmup, frames, timer):
    """One thread per stream; throughput = measured frames over the span in which all streams were measuring."""
    import cv2

    lock = threading.Lock()
    spans = []
    barrier = threading.Barrier(len(caps))

    def worker(s):
        times = []
        for k in range(warmup + frames):
            if k == warmup:
                barrier.wait()                       # every stream is warm before measuring starts
            t0 = time.perf_counter()
            img = None
            for _ in range(step):
                ok, img = caps[s].read()
                if not ok:
                    caps[s].set(cv2.CAP_PROP_POS_FRAMES, 0)
                    ok, img = caps[s].read()
            t1 = time.perf_counter()
            d = dets[s].track(img)
            t2 = time.perf_counter()
            trackers[s].update(d, t2)
            metrics = trackers[s].metrics(t2)
            t3 = time.perf_counter()
            aggs[s].add(metrics, d)
            aggs[s].state(t3, heartbeat_s=30)
            t4 = time.perf_counter()
            if k >= warmup:
                times.append((t0, t4))
                with lock:
                    for stage, ms in zip(STAGES, ((t1 - t0), (t2 - t1), (t3 - t2), (t4 - t3), (t4 - t0))):
                        timer.add(stage, ms * 1000)
        with lock:
            spans.append((times[0][0], times[-1][1], len(times)))

    threads = [threading.Thread(target=worker, args=(s,)) for s in range(len(caps))]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    start, end = min(s[0] for s in spans), max(s[1] for s in spans)
    return sum(s[2] for s in spans), end - start


def capacity(video: str, model: str, device: str, imgsz: int, batch: int, frames: int, warmup: int, half: bool) -> dict:
    """Detector capacity (F_gpu): frames decoded beforehand, fed in batches; excludes video decoding and tracking,
    which run on the CPU and are measured by the normal pipeline benchmark."""
    import cv2

    from .detector import YoloeDetector

    det = YoloeDetector(model, device, imgsz, half=half)
    cap = cv2.VideoCapture(video)
    pool = []
    while len(pool) < 64:
        ok, img = cap.read()
        if not ok:
            break
        pool.append(img)
    cap.release()
    run = lambda k: det.model.predict([pool[(k * batch + i) % len(pool)] for i in range(batch)], imgsz=imgsz,
                                     conf=det.conf, device=det.device, half=det.half, verbose=False)
    for k in range(max(1, warmup // batch)):
        run(k)
    calls = max(1, frames // batch)
    t0 = time.perf_counter()
    for k in range(calls):
        run(k)
    elapsed = time.perf_counter() - t0
    return {"model": Path(model).name, "device": device, "half": half, "imgsz": imgsz, "batch": batch,
            "frames": calls * batch, "capacity_fps": round(calls * batch / elapsed, 1),
            "ms_per_batch": round(elapsed / calls * 1000, 1), "hardware": hardware()}


def markdown_row(r: dict) -> str:
    st = r["stages"]
    mode = f"{r['streams']}{' parallel' if r.get('parallel') else ''}"
    return (f"| {r['model']} | {r['device']}{' FP16' if r.get('half') else ''} | {r['imgsz']} | {mode} | {st['decode']['mean_ms']:.1f} | "
            f"{st['inference']['mean_ms']:.1f} / {st['inference']['p95_ms']:.1f} | {st['lanes']['mean_ms']:.2f} | "
            f"{st['end_to_end']['mean_ms']:.1f} / {st['end_to_end']['p95_ms']:.1f} | {r['throughput_fps']:.1f} |")


MARKDOWN_HEADER = ("| Model | Device | Input px | Streams | Decode mean (ms) | Inference mean / p95 (ms) | Lanes mean (ms) | "
                   "End-to-end mean / p95 (ms) | Processed FPS |\n|---|---|---|---|---|---|---|---|---|")


def main(argv=None) -> None:
    p = argparse.ArgumentParser(prog="python -m tos_worker.benchmark")
    p.add_argument("--video", required=True)
    p.add_argument("--model", default="yoloe-11s-seg_openvino_model")
    p.add_argument("--device", default="intel:gpu", help="intel:gpu | intel:cpu | cpu | cuda:0; comma list per stream")
    p.add_argument("--imgsz", type=int, default=480)
    p.add_argument("--streams", type=int, default=1)
    p.add_argument("--frames", type=int, default=300, help="measured frames per stream")
    p.add_argument("--warmup", type=int, default=100, help="unmeasured frames per stream")
    p.add_argument("--sample-fps", type=float, default=10)
    p.add_argument("--lanes", help="camera config JSON (default: one lane covering the frame)")
    p.add_argument("--parallel", action="store_true", help="one thread per stream")
    p.add_argument("--half", action="store_true", help="FP16 inference (NVIDIA GPU, .pt models)")
    p.add_argument("--capacity", type=int, metavar="BATCH", help="measure detector capacity with this batch size")
    p.add_argument("--out", help="append the JSON result to this file (one result per line)")
    a = p.parse_args(argv)
    if a.capacity:
        c = capacity(a.video, a.model, a.device, a.imgsz, a.capacity, a.frames, a.warmup, a.half)
        if a.out:
            with open(a.out, "a", encoding="utf-8") as f:
                f.write(json.dumps(c) + "\n")
        print(f"capacity | {c['model']} | {c['device']}{' FP16' if c['half'] else ''} | {c['imgsz']} px | batch {c['batch']} | "
              f"{c['capacity_fps']} frames/s | {c['ms_per_batch']} ms per batch")
        return
    r = run(a.video, a.model, a.device, a.imgsz, a.streams, a.frames, a.warmup, a.sample_fps, a.lanes, a.parallel, a.half)
    if a.out:
        with open(a.out, "a", encoding="utf-8") as f:
            f.write(json.dumps(r) + "\n")
    print(MARKDOWN_HEADER)
    print(markdown_row(r))
    print("targets met:", r["meets"])


if __name__ == "__main__":
    main()

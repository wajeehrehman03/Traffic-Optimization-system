# VD-03 / TID9: detection performance (measured 30 Dec 2026, optimised and GPU reference added the same day)

## Setup

| Item | Value |
|---|---|
| Machine | Team laptop: 12th Gen Intel Core i5-1235U, Intel Iris Xe integrated graphics, no NVIDIA GPU |
| Software | Python 3.12, Ultralytics 8.4.265, OpenVINO 2026.5.1 |
| Model | Pretrained `yoloe-11s-seg`, OpenVINO export, 8 prompts baked in, 480 x 480 input, FP32, no training |
| Video | Public clip `mixkit-4401-720.mp4` (1280 x 720, 30 FPS), sampled at 10 FPS, 4 lane polygons |
| Method | `python -m tos_worker.benchmark`: 100 warm-up frames, then 300 measured frames per stream; streams run round-robin with one tracker each |

Version 6.1 planned an RTX 3080 with `yoloe-11l-seg` in FP16 and 30-minute runs. That hardware is not available,
so the numbers below are for the laptop above and short runs (300 frames per stream).

## Results (initial, before optimisation)

| Device | Input px | Streams | Decode mean (ms) | Inference mean / p95 (ms) | Lanes mean (ms) | End-to-end mean / p95 (ms) | Processed FPS |
|---|---|---|---|---|---|---|---|
| Iris Xe (OpenVINO GPU) | 480 | 1 | 8.1 | 37.0 / 65.0 | 0.04 | 45.2 / 73.8 | 22.1 |
| Iris Xe (OpenVINO GPU) | 480 | 2 | 8.7 | 41.0 / 74.3 | 0.05 | 49.7 / 82.4 | 20.1 |
| Iris Xe (OpenVINO GPU) | 480 | 4 | 10.4 | 47.4 / 86.3 | 0.06 | 57.9 / 98.4 | 17.3 |
| i5-1235U (OpenVINO CPU) | 480 | 1 | 10.4 | 189.2 / 264.7 | 0.07 | 199.6 / 281.0 | 5.0 |
| i5-1235U (OpenVINO CPU) | 480 | 4 | 9.8 | 172.0 / 255.7 | 0.07 | 181.9 / 266.1 | 5.5 |

"Inference" includes ByteTrack tracking. "End-to-end" is read + decode + inference + lanes + summary for one
processed frame; network upload runs on a separate thread and is not included.

## Against the TID9 targets (initial; see the updated conclusion at the end)

| Target (Version 6.1) | Iris Xe, 1 stream | Iris Xe, 4 streams | Met? |
|---|---|---|---|
| Mean inference < 50 ms | 37.0 ms | 47.4 ms | Yes |
| p95 inference < 70 ms | 65.0 ms | 86.3 ms | 1 stream only |
| >= 50 processed frames/s with 4 streams | - | 17.3 FPS | **No** |
| End-to-end < 200 ms | 45.2 ms | 57.9 ms | Yes |

The integrated GPU handles one camera at 10 FPS with headroom (22 FPS capacity), or two cameras at 10 FPS. Four
cameras at 10 FPS (40 FPS needed) do not fit: about 17 FPS in total, so each camera would get about 4 FPS. The
processor alone gives about 5 FPS and is only a fallback.

## Sampling and queue policy (worker)

- The reader thread keeps at most **2 frames**; older frames are dropped and counted.
- `AdaptiveSampler` watches the average processing time. If it exceeds 90% of the frame budget, the sampling rate
  steps down 10 -> 7.5 -> 5 FPS (the Version 6.1 fallback); with clear headroom it steps back up. Skipped frames
  are then planned, not lost from the queue.

30-second worker runs on the same clip (detection, lanes, uplink to a local stub server):

| Device | Frames processed | Final sampling rate | Rate changes | Drops during warm-up | Drops after warm-up | Uplink failures |
|---|---|---|---|---|---|---|
| Iris Xe | 289 | 10 FPS | none | 11 | **0** | 0 |
| CPU | 164 | 5 FPS | 10 -> 7.5 -> 5 | 9 | **0** | 0 |

Drops during warm-up happen while OpenVINO compiles the model for the first frames (about 1 s).

## Optimisation on the laptop (no discrete GPU), 30 Dec 2026

Same machine, same clip, TID9 protocol (100 warm-up + 300 measured frames per stream). `--parallel` runs one
thread per camera stream (as one worker per camera would), so OpenVINO overlaps the requests on the iGPU.

| Configuration | Device | Input px | Streams | Inference mean / p95 (ms) | End-to-end mean / p95 (ms) | Processed FPS |
|---|---|---|---|---|---|---|
| FP32, round-robin (baseline above) | Iris Xe | 480 | 4 | 47.4 / 86.3 | 57.9 / 98.4 | 17.3 |
| FP32, parallel | Iris Xe | 480 | 4 | 79.6 / 142.2 | 92.8 / 155.7 | 42.0 |
| INT8 (NNCF, calibrated on 329 unlabelled frames) | Iris Xe | 480 | 1 | 35.6 / 69.5 | 44.4 / 77.5 | 22.5 |
| INT8, parallel | Iris Xe | 480 | 4 | 88.4 / 173.1 | 107.4 / 194.6 | 36.9 |
| INT8 | i5 CPU | 480 | 1 | 75.4 / 121.9 | 83.1 / 130.3 | 12.0 (FP32: 5.0) |
| FP32 iGPU + INT8 CPU, parallel | both | 480 | 4 | 137.1 / 289.1 | 152.2 / 306.2 | 20.2 |
| FP32, parallel | Iris Xe | 384 | 4 | 76.3 / 139.8 | 92.7 / 156.5 | 42.7 |
| FP32, parallel | Iris Xe | 320 | 4 | 64.7 / 126.7 | 80.4 / 143.9 | 49.6 |
| FP32, parallel, **640x360 camera sub-stream** | Iris Xe | 384 | 4 | 67.1 / 94.2 | 70.7 / 98.5 | **56.0** |
| FP32, parallel, 640x360 camera sub-stream | Iris Xe | 320 | 4 | 54.4 / 84.7 | 58.1 / 88.7 | **67.9** |

Findings:
- Parallel streams are the biggest gain (17.3 -> 42 FPS): the iGPU was idle while each frame was decoded and post-processed.
- INT8 does not help on the Iris Xe at this model size, but makes the processor 2.5x faster (189 -> 75 ms).
  Using the processor and the iGPU together is slower, because the processor is also decoding four video streams.
- Decoding 1280x720 video costs about 15 ms of processor time per frame. IP cameras provide a low-resolution
  sub-stream for analytics; at 640x360 decoding drops to about 3.5 ms.
- Smaller inputs are faster but less accurate (COCO mAP50 for objects >= 32 x 32 px: 0.619 at 480, 0.594 at 384,
  0.542 at 320; see `vd01-vd02-accuracy.md`). **Recommended four-camera setting: 384 px with the 640x360
  sub-stream, one worker thread per camera: 56 FPS, mAP50 -0.025 against 480 px.** One camera keeps 480 px.

## Reference GPU (Google Colab, NVIDIA Tesla T4, FP16), 30 Dec 2026

Used for this benchmark only; the system does not depend on Colab. Same clip, same protocol, Ultralytics 8.4.265.
The Colab host has 2 virtual CPUs, so the pipeline figures (which include decoding on that CPU) are limited by the
host, not the GPU; the capacity figures feed pre-decoded frames to the detector in batches (F_gpu in Version 6.1).

| Model | Input px | Mode | Inference mean / p95 (ms) | End-to-end mean / p95 (ms) | Frames/s |
|---|---|---|---|---|---|
| yoloe-11l-seg (Version 6.1 model) | 640 | pipeline, 1 stream | **32.8 / 45.5** | 44.9 / 64.7 | 22.2 |
| yoloe-11l-seg | 640 | pipeline, 4 streams round-robin | 33.6 / 47.0 | 46.6 / 67.0 | 21.5 |
| yoloe-11l-seg | 640 | pipeline, 4 streams parallel | 145.3 / 189.9 | 179.3 / 250.5 | 22.2 |
| yoloe-11s-seg | 480 | pipeline, 1 stream | 19.4 / 27.3 | 29.8 / 44.6 | 33.5 |
| yoloe-11s-seg | 480 | pipeline, 4 streams parallel | 92.0 / 131.4 | 127.7 / 192.7 | 31.1 |
| yoloe-11s-seg | 480 | capacity, batch 1 / batch 8 | - | - | 31.7 / **287.1** |
| yoloe-11l-seg | 640 | capacity, batch 1 / batch 8 | - | - | 20.7 / **91.8** |

## Conclusion (updated)

| Target (TID9) | Laptop, best four-camera setting | Colab T4, yoloe-11l-seg FP16 | Met? |
|---|---|---|---|
| Mean inference < 50 ms | 37.0 ms with 1 stream; 67.1 ms per frame with 4 parallel streams (queueing) | 32.8 ms | Yes for 1 stream and on the GPU; not per frame under 4-stream load on the laptop |
| p95 inference < 70 ms | 65.0 ms with 1 stream; 94.2 ms with 4 parallel | 45.5 ms | As above |
| >= 50 frames/s with 4 streams | **56.0 FPS** (384 px, sub-stream) | **91.8 frames/s** detector capacity (batch 8) | **Yes** |
| End-to-end < 200 ms | 70.7 ms mean, 98.5 ms p95 | 44.9 ms | **Yes** |

VD-03 is now met on throughput and end-to-end latency on the laptop (with the documented trade-offs: 384 px input,
camera sub-stream, one thread per camera) and fully on a reference GPU. The per-frame inference latency target is
met for one camera on the laptop but not under four-camera load, where frames wait for the shared iGPU.

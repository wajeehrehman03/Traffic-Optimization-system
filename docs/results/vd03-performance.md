# VD-03 / TID9: detection performance (measured 30 Dec 2026)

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

## Results

| Device | Input px | Streams | Decode mean (ms) | Inference mean / p95 (ms) | Lanes mean (ms) | End-to-end mean / p95 (ms) | Processed FPS |
|---|---|---|---|---|---|---|---|
| Iris Xe (OpenVINO GPU) | 480 | 1 | 8.1 | 37.0 / 65.0 | 0.04 | 45.2 / 73.8 | 22.1 |
| Iris Xe (OpenVINO GPU) | 480 | 2 | 8.7 | 41.0 / 74.3 | 0.05 | 49.7 / 82.4 | 20.1 |
| Iris Xe (OpenVINO GPU) | 480 | 4 | 10.4 | 47.4 / 86.3 | 0.06 | 57.9 / 98.4 | 17.3 |
| i5-1235U (OpenVINO CPU) | 480 | 1 | 10.4 | 189.2 / 264.7 | 0.07 | 199.6 / 281.0 | 5.0 |
| i5-1235U (OpenVINO CPU) | 480 | 4 | 9.8 | 172.0 / 255.7 | 0.07 | 181.9 / 266.1 | 5.5 |

"Inference" includes ByteTrack tracking. "End-to-end" is read + decode + inference + lanes + summary for one
processed frame; network upload runs on a separate thread and is not included.

## Against the TID9 targets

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

## Conclusion

On the available hardware, VD-03 is **partly met**. The per-frame latency targets (mean < 50 ms, end-to-end
< 200 ms) are met for one to four streams on the integrated GPU. The p95 target is met only for one stream, and
the throughput target of 50 frames/s with four streams is **not met** (17.3 FPS). The system runs one camera at
10 FPS with no drops after warm-up. Meeting the multi-camera target needs a discrete GPU, as planned in Version 6.1.

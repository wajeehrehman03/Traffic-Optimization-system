# TID30 / NFR-02: scalability towards 50 intersections (measured 31 Dec 2026)

## Setup

`apps/api/scripts/load-test.js` starts the real Express API (`createApp`, real ingest route, real Firestore store) on
the laptop against the **Firestore emulator**, and replays 2-second summaries for 10, 20, 30, 40 and 50 intersections
(4 cameras each). Each stage runs for 60 s. A dashboard-style Firestore listener on INT-001 measures the delay from
capture to listener.

```bash
firebase emulators:exec --only firestore --project demo-tos-load "node apps/api/scripts/load-test.js --stage-s 60"
```

The production project was not used. The Spark plan allows 20,000 writes and 50,000 reads per day, while 50
intersections at one summary every 2 s means 90,000 writes per hour.

## Results - one summary per intersection (as designed: the site worker merges its 4 cameras)

| Intersections | Cameras | Requests/s | Requests | Errors | API p50 | API p95 | API max | Listener p95 |
|---|---|---|---|---|---|---|---|---|
| 10 | 40 | 5 | 300 | 0 | 96 ms | 138 ms | 1,347 ms (first request, warm-up) | 110 ms |
| 20 | 80 | 10 | 600 | 0 | 95 ms | 115 ms | 125 ms | 85 ms |
| 30 | 120 | 15 | 900 | 0 | 102 ms | 120 ms | 126 ms | 93 ms |
| 40 | 160 | 20 | 1,200 | 0 | 107 ms | 138 ms | 151 ms | 109 ms |
| **50** | **200** | **25** | **1,500** | **0** | **116 ms** | **161 ms** | 169 ms | **127 ms** |

**Verdict - Pass:** at 50 intersections the API p95 is 161 ms (target < 500 ms), with no errors and no write
contention, and the listener delay p95 is 127 ms (budget 1 s).

## Contention case - every camera writes the same intersection document

`--mode camera`: the 4 cameras of an intersection send separate summaries, so each 2-second tick runs 4 concurrent
transactions on the same `currentTrafficState` document.

| Intersections | Requests/s | Errors | API p50 | API p95 |
|---|---|---|---|---|
| 10 | 6.7 | 0 | 3,172 ms | 6,211 ms |
| 50 | 30 | 0 | 3,134 ms | 3,724 ms |

No request failed, but transactions on the same document queue up (p50 about 3 s). Firestore's guideline is about
one sustained write per second per document. Design rule (Version 6.1, Section 5.5.3): **one worker per site merges
its cameras and writes one live state per intersection.** The demo feeder and the real worker both follow it.

## GPU worker sizing (Version 6.1 formula)

R_total = 50 intersections x 4 cameras x 10 frames/s = 2,000 frames/s; workers = ceil(R_total / (0.8 x F_gpu)).

| Hardware (TID9, `docs/results/vd03-performance.md`) | F_gpu | Workers for 50 intersections |
|---|---|---|
| NVIDIA T4 (Colab), YOLOE-11l | 92 frames/s | ceil(2000 / 73.6) = **28** |
| Laptop Intel Iris Xe (OpenVINO), YOLOE-11s, 384 px | 56 frames/s | ceil(2000 / 44.8) = **45** |

## Deviations

- Emulator instead of a staging Firestore project, because the Spark quota is too small for the load. The emulator
  is a single Java process on the laptop, so the numbers are an upper bound for the API and lower than what
  Firestore itself would allow.
- 60-second stages instead of a 1-hour ramp.
- API on the laptop instead of the hosting platform. Vercel and AWS Lambda would also scale out function instances.

# VD-04 / TID10: annotated preview display delay (measured 30 Dec 2026)

## Setup

End-to-end run on the team laptop. Nothing was mocked: the worker (`python -m tos_worker`, yoloe-11s on the Iris Xe
iGPU, clip `mixkit-4401-720.mp4` looped) sent uplinks to the real Express API, which wrote to the Firestore emulator.
A Firestore listener on `cameraPreviews/CAM-001-N` played the dashboard's part and recorded each frame's age when it
arrived (arrival time minus the worker's capture time).

Timeline: worker started; preview requested at 15 s (as `POST /api/cameras/:id/preview` does); request cleared at
45 s; worker stopped at 75 s. Default Spark-plan intervals: state on change (at most every 5 s), snapshot every 60 s,
poll every 5 s, preview every 2 s.

## Results

| Measure | Value | TID10 target |
|---|---|---|
| Time from request to first preview | 4.0 s | - |
| Previews received in the 30 s window | 13 | - |
| Mean interval between previews | 2.05 s | refreshed every 2 s |
| Preview age at the listener: mean / p95 / max | 89 / 116 / 116 ms | <= 4 s |
| JPEG size (480 px, quality 60) | 29 KB mean | - |
| Previews written more than 6 s after the request was cleared | 0 | uploads stop when the viewer closes |

Same run, other figures: 738 frames processed at 10 FPS, 0 drops after warm-up, 30 uplink messages, 0 failures,
8 `currentTrafficState` writes in 75 s, 1 `trafficSnapshots` document, camera status changed from PENDING to ACTIVE.

## Notes

- The time from request to first preview (4.0 s) is mostly the worker's 5 s poll interval: the request reaches the
  worker with its next uplink response. A shorter poll interval lowers it at the cost of more Firestore reads.
- The measured age covers the worker, the API, the Firestore write and listener delivery. It does not include the
  browser's image decoding or the dashboard's network to Firebase, which add a little on a real deployment.
- Version 6.1 planned Cloud Storage for previews. On the Spark plan the JPEG is stored in Firestore instead
  (`cameraPreviews/{cameraId}`), written only while the preview is open.

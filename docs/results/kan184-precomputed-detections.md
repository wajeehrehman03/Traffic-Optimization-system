# KAN-184 - Precomputed detections for the demo camera feeds

Date: 2 January 2027 · Owner: Tehreem (VD-02) · Script: `worker/tos_worker/precompute.py`

The camera monitoring page plays prerecorded clips and draws the boxes the project's pretrained detector actually
produced on each frame. The browser cannot run YOLOE, so every clip was processed once, offline, on the development
laptop, and the per-frame output is stored next to the clip (Amplify Storage `demo/detections/`, served at
`/media/detections/`). No boxes are synthesised or interpolated.

## Setup

| Item | Value |
|---|---|
| Model | YOLOE-11L-seg (pretrained, no training), text prompts: car, motorcycle, bus, truck, auto rickshaw, ambulance, fire engine, police vehicle |
| Runtime | OpenVINO export (`yoloe-11l-seg_openvino_model-640`), Intel Iris Xe integrated GPU, 640 px input, confidence >= 0.25 |
| Tracker | ByteTrack (Ultralytics default settings), new tracker per clip |
| Counting line | 62 % of the frame height; a crossing = a track's bottom-centre moving across the line |
| Footage | 12 Mixkit stock clips at 360p (Mixkit licence, see `docs/media-licences.md`) |

YOLOE-11S (the live worker's model on this laptop) was tried first: on the aerial clips it found far fewer vehicles
(e.g. mixkit-2034: 7 tracks vs 25 with 11L), so the offline run uses the larger model. Clips mixkit-1755 and
mixkit-36261 were dropped (7 and 2 tracks: too few vehicles for a useful overlay).

## Results per clip (raw model output)

Classes: car / motorcycle / bus / truck / emergency (ambulance + fire engine + police vehicle), counted as unique
ByteTrack tracks. Timing = model inference per frame on the laptop, mean / p95 in ms (first 3 frames excluded).

| Clip | Frames | FPS | Tracks | car / moto / bus / truck / emerg. | Mean conf. | Max in frame | Crossings | ms/frame |
|---|---|---|---|---|---|---|---|---|
| mixkit-100-360.mp4 | 282 | 23.976 | 28 | 20 / 0 / 0 / 3 / 5 | 41.6% | 8 | 6 | 216.6 / 268.7 |
| mixkit-14089-360.mp4 | 507 | 25 | 99 | 35 / 0 / 13 / 21 / 30 | 47.7% | 17 | 8 | 232.5 / 313.4 |
| mixkit-2034-360.mp4 | 1055 | 23.976 | 25 | 16 / 0 / 5 / 4 / 0 | 38% | 3 | 0 | 248.1 / 325.7 |
| mixkit-3323-360.mp4 | 252 | 25 | 18 | 10 / 0 / 0 / 6 / 2 | 45.3% | 4 | 0 | 164.7 / 179.6 |
| mixkit-35807-360.mp4 | 299 | 25 | 22 | 8 / 0 / 7 / 7 / 0 | 41.3% | 6 | 3 | 203.6 / 264 |
| mixkit-4251-360.mp4 | 287 | 30 | 98 | 65 / 0 / 21 / 11 / 1 | 45.3% | 13 | 2 | 179.4 / 200.9 |
| mixkit-4331-360.mp4 | 447 | 30 | 20 | 16 / 2 / 0 / 0 / 2 | 64.8% | 3 | 0 | 194.7 / 239.3 |
| mixkit-4332-360.mp4 | 596 | 30 | 55 | 54 / 0 / 0 / 1 / 0 | 50.9% | 5 | 0 | 208.8 / 240.7 |
| mixkit-4401-360.mp4 | 594 | 30 | 63 | 14 / 1 / 32 / 16 / 0 | 46.5% | 7 | 6 | 178.1 / 223 |
| mixkit-4442-360.mp4 | 216 | 24 | 86 | 55 / 0 / 5 / 14 / 12 | 49.5% | 11 | 0 | 184.9 / 211.2 |
| mixkit-57-360.mp4 | 803 | 23.976 | 76 | 65 / 4 / 4 / 2 / 1 | 50.5% | 15 | 21 | 226.3 / 285.8 |
| mixkit-6754-360.mp4 | 763 | 30 | 44 | 17 / 10 / 3 / 5 / 9 | 66.6% | 5 | 7 | 168.9 / 192.3 |

## How to read these numbers

- **Not accuracy.** These clips have no ground-truth labels, so precision/recall cannot be computed from them.
  Confidence is the model's score per box. The measured validation results (TID6/TID8 on 2,050 human-labelled
  COCO images) are on the Model performance page and in `docs/results/`.
- **Known false positives.** The open-vocabulary prompts mislabel some vehicles: taxis and vans are sometimes
  reported as "police vehicle" or "ambulance" (e.g. 12 emergency tracks on the Times Square clip 4442, which has
  no emergency vehicle), and ByteTrack can split one vehicle into several tracks when it is briefly occluded, so
  "Tracks" over-counts vehicles on busy clips. The overlay shows exactly this output.
- **Timing** is what the laptop measured while processing (~170-250 ms/frame for 11L at 640 px). The live worker
  uses YOLOE-11S at 384-480 px (22-56 FPS, TID9); the offline run trades speed for better boxes.

Reproduce: `python -m tos_worker.precompute <clips...> --model <openvino dir> --imgsz 640 --out <dir>`, then
`node scripts/upload-demo-media.mjs --media <dir> --assign`.

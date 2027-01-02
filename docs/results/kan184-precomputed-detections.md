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
| Footage | 6 street- and pole-level South Asian junction clips (Pexels / Pixabay licences, see `docs/third-party-licences.md`), cut to 20 s, 640x360, 25 FPS |

YOLOE-11S (the live worker's model on this laptop) was tried first on the earlier aerial footage and found far fewer
vehicles (e.g. mixkit-2034: 7 tracks vs 25 with 11L), so the offline run uses the larger model.

## Results per clip (raw model output)

Classes: car / motorcycle / bus / truck / auto rickshaw / emergency (ambulance + fire engine + police vehicle),
counted as unique ByteTrack tracks. "Confirmed emergency" applies the EV-03 rule the worker uses (Algorithm 3: the
same track at >= 50 % for 3 consecutive frames), which is also what the dashboard uses for its emergency alert.
Timing = model inference per frame on the laptop, mean / p95 in ms (first 3 frames excluded). Run 2 January 2027.

| Clip | Frames | FPS | Tracks | car / moto / bus / truck / rickshaw / emerg. | Mean conf. | Max in frame | Crossings | Confirmed emergency | ms/frame |
|---|---|---|---|---|---|---|---|---|---|
| pexels-35549732-karachi-360.mp4 | 319 | 25 | 86 | 28 / 47 / 1 / 8 / 0 / 2 | 52.7% | 9 | 10 | 1 track (3 frames) | 177.6 / 213.9 |
| pexels-41334808-dhaka-rickshaws-360.mp4 | 379 | 25 | 115 | 17 / 46 / 15 / 12 / 21 / 4 | 41.7% | 24 | 1 | 1 track (213 frames) | 209.5 / 245.9 |
| pixabay-153283-kolkata-360.mp4 | 500 | 25 | 49 | 24 / 4 / 16 / 3 / 0 / 2 | 68.3% | 11 | 9 | none | 182.0 / 211.7 |
| pixabay-84223-india-intersection-360.mp4 | 220 | 25 | 26 | 10 / 3 / 3 / 3 / 3 / 4 | 45.6% | 7 | 0 | none | 168.4 / 195.9 |
| pixabay-84224-autorickshaw-360.mp4 | 190 | 25 | 22 | 10 / 4 / 2 / 3 / 0 / 3 | 45.5% | 7 | 1 | none | 166.1 / 186.6 |
| pixabay-8698-india-crossroads-360.mp4 | 500 | 25 | 169 | 56 / 43 / 37 / 26 / 5 / 2 | 51.8% | 14 | 28 | none | 173.1 / 195.5 |

None of the clips contains an emergency vehicle. Every emergency-class track above is a false positive, and two
survive the confirmation rule:
- **Dhaka:** a green CNG auto-rickshaw is reported as "police vehicle" (up to 54 %) for most of the clip, so the
  dashboard shows "Emergency vehicle in frame" on that feed. This is the model's real behaviour with the auto
  rickshaw, a class it was never evaluated on (no labelled data, see `vd01-vd02-accuracy.md`).
- **Karachi:** one car is confirmed for 3 frames.
- A Lahore clip (Pexels 17814090) was processed as well and dropped: it was filmed from inside traffic rather than
  from a fixed position, and the model labelled the pickup in front as "police vehicle" in 300 of 500 frames.

Auto rickshaws are found on the Dhaka clip (21 tracks) but mostly reported as car or truck on the Indian clips,
including the auto-rickshaw queue (0 of its rickshaws labelled as such).

## Earlier run (Mixkit footage, replaced 2 January 2027)

The first version used 12 Mixkit clips, mostly aerial views of Western cities; replaced after user feedback (too
fast, not South Asian, not CCTV-like). Results kept for reference:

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

Clips were prepared with ffmpeg (`-t 20 -vf scale=640:360,fps=25,format=yuv420p`, H.264). Reproduce: `python -m tos_worker.precompute <clips...> --model <openvino dir> --imgsz 640 --out <dir>`, then
`node scripts/upload-demo-media.mjs --media <dir> --assign`.

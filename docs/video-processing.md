# Demo video processing and AI overlays

The dashboard cannot run YOLOE in the browser, so each demo clip is processed once, offline, with the project's
own model, and the per-frame output is played back in sync with the video. Nothing is synthesised.

## 1. Model

```bash
cd worker
python -m tos_worker.export_model --weights yoloe-11l-seg.pt --prompt-set default --imgsz 640 --out ../../tos-models
```

Downloads the official Ultralytics weights and exports them to OpenVINO with the project's text prompts
(car, motorcycle, bus, truck, auto rickshaw, ambulance, fire engine, police vehicle).

## 2. Precompute detections

```bash
python -m tos_worker.precompute <clips...>.mp4 --model ../../tos-models/yoloe-11l-seg_openvino_model-640 --imgsz 640 --out <media>/detections
```

For every frame: boxes (normalised 0..1000), class, confidence and ByteTrack id; plus counting-line crossings,
a per-clip summary and the inference time measured on the machine. Results for the 13 demo clips:
[results/kan184-precomputed-detections.md](results/kan184-precomputed-detections.md).

## 3. Upload and assign to cameras

```bash
npx ampx generate outputs --app-id <app id> --branch main      # amplify_outputs.json (bucket name)
node scripts/upload-demo-media.mjs --media <media> --assign --also CAM-001-N --scenarios scripts/demo-camera-scenarios.json
# demo/videos + demo/detections; each camera gets the clip and scenario tag (emergency/heavy/normal/night) listed in
# scripts/demo-camera-scenarios.json (cameras not listed get a round-robin clip)
```

The next Amplify build copies `demo/` from the bucket into the site (`/media/...`), so clips are served from
the dashboard's own domain (same origin, CDN-cached). The Amplify build role needs read access to `demo/*` of the
media bucket (inline policy `tos-demo-media-read`).

## 4. Playback

`apps/web/src/camera/overlay.js` maps the video time to the frame the model processed
(`floor(currentTime x fps) mod frameCount`) and draws that frame's boxes on a canvas, redrawn per video frame
(`requestVideoFrameCallback`). Pausing, looping and switching cameras keep the overlay in sync because it is
always derived from the video's own clock. Clips play at 0.6x (`PLAYBACK_RATE` in `media.js`) so the traffic reads
like a live CCTV feed. Emergency-class boxes are highlighted and raise "Emergency vehicle in frame" only once the
track meets the EV-03 rule from Settings (default >= 50 % for 3 consecutive frames, as in the worker); unconfirmed
ones are drawn dashed with a "?". Class colours: car blue, motorcycle yellow, bus purple, truck orange,
emergency red, other green.

## What the numbers mean

- Confidence = the model's score for a box, not accuracy.
- Timing = measured inference on the precompute laptop (YOLOE-11L 640 px: ~165-250 ms/frame).
- Accuracy = the TID6/TID8 validation on human-labelled COCO images (Model performance page).

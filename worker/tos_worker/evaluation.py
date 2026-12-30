"""Detection evaluation (S2-12, TID6/TID8): precision, recall, F1, AP50 and mAP50 at IoU >= 0.5.

Ground truth and predictions use YOLO text files, one per image (same file stem):
    labels:       <class_id> <cx> <cy> <w> <h>            (normalised 0..1)
    predictions:  <class_id> <cx> <cy> <w> <h> <conf>
Class ids follow VEHICLE_PROMPTS order (0 car, 1 motorcycle, 2 bus, 3 truck, 4 auto rickshaw).

    python -m tos_worker.evaluation --labels data/test/labels --predictions runs/test/labels --out report.json
    python -m tos_worker.evaluation --labels data/calib/labels --predictions runs/calib/labels --sweep
    python -m tos_worker.evaluation --predict data/test/images --predictions runs/test/labels --model <yoloe export>

The pretrained detector is never trained on these frames; the calibration split only chooses thresholds.
"""
from __future__ import annotations

import argparse
import json
from collections import defaultdict
from pathlib import Path

import numpy as np

from .config import VEHICLE_PROMPTS

IOU_THRESHOLD = 0.5
SWEEP = [round(0.20 + 0.05 * i, 2) for i in range(9)]   # 0.20 .. 0.60

# Table 78 acceptance targets: (precision, recall, F1); mAP50 >= 0.70 over all classes.
TARGETS = {
    "car": (0.90, 0.85, 0.87), "bus": (0.85, 0.80, 0.82), "truck": (0.85, 0.80, 0.82),
    "motorcycle": (0.80, 0.75, 0.77), "auto rickshaw": (0.70, 0.65, 0.67),
}
MAP50_TARGET = 0.70


def iou(a, b) -> float:
    """IoU of two boxes in (cx, cy, w, h)."""
    ax1, ay1, ax2, ay2 = a[0] - a[2] / 2, a[1] - a[3] / 2, a[0] + a[2] / 2, a[1] + a[3] / 2
    bx1, by1, bx2, by2 = b[0] - b[2] / 2, b[1] - b[3] / 2, b[0] + b[2] / 2, b[1] + b[3] / 2
    iw, ih = max(0.0, min(ax2, bx2) - max(ax1, bx1)), max(0.0, min(ay2, by2) - max(ay1, by1))
    inter = iw * ih
    union = a[2] * a[3] + b[2] * b[3] - inter
    return inter / union if union > 0 else 0.0


def read_yolo(path: Path, with_conf: bool) -> list[tuple]:
    if not path.exists():
        return []
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        parts = line.split()
        if not parts:
            continue
        cls, box = int(parts[0]), tuple(float(v) for v in parts[1:5])
        rows.append((cls, box, float(parts[5]) if with_conf and len(parts) > 5 else 1.0))
    return rows


def load_dataset(labels_dir: str, preds_dir: str) -> dict[str, tuple[list, list]]:
    labels, preds = Path(labels_dir), Path(preds_dir)
    stems = sorted({p.stem for p in labels.glob("*.txt")})
    return {s: (read_yolo(labels / f"{s}.txt", False), read_yolo(preds / f"{s}.txt", True)) for s in stems}


def image_sizes(images_dir: str) -> dict[str, tuple[int, int]]:
    import cv2

    out = {}
    for p in Path(images_dir).iterdir():
        img = cv2.imread(str(p), cv2.IMREAD_REDUCED_GRAYSCALE_8)
        if img is not None:
            out[p.stem] = (img.shape[1] * 8, img.shape[0] * 8)     # approximate full size from the 1/8 decode
    return out


def filter_min_size(data: dict, sizes: dict[str, tuple[int, int]], min_pixels: float) -> dict:
    """Drops ground-truth and predicted boxes smaller than min_pixels (area in image pixels) - the same idea as
    COCO's small / medium / large split (32 x 32 = 1024). Applied to both sides, so no box is unfairly penalised."""
    def keep(stem, box):
        w, h = sizes.get(stem, (1, 1))
        return box[2] * w * box[3] * h >= min_pixels
    return {s: ([g for g in gts if keep(s, g[1])], [p for p in preds if keep(s, p[1])]) for s, (gts, preds) in data.items()}


def match_class(data, cls: int):
    """Greedy matching by confidence for one class. Returns (scores, is_tp) over predictions and the GT count."""
    scores, tps, n_gt = [], [], 0
    for gts, preds in data.values():
        g = [b for c, b, _ in gts if c == cls]
        n_gt += len(g)
        used = [False] * len(g)
        for _, box, conf in sorted((p for p in preds if p[0] == cls), key=lambda p: -p[2]):
            best, best_j = 0.0, -1
            for j, gb in enumerate(g):
                if not used[j]:
                    v = iou(box, gb)
                    if v > best:
                        best, best_j = v, j
            hit = best >= IOU_THRESHOLD
            if hit:
                used[best_j] = True
            scores.append(conf)
            tps.append(hit)
    return np.asarray(scores), np.asarray(tps, dtype=bool), n_gt


def average_precision(scores, tps, n_gt) -> float:
    """All-point interpolated AP (area under the precision-recall curve)."""
    if n_gt == 0 or len(scores) == 0:
        return 0.0
    order = np.argsort(-scores, kind="stable")
    tp = np.cumsum(tps[order])
    fp = np.cumsum(~tps[order])
    recall = tp / n_gt
    precision = tp / np.maximum(tp + fp, 1e-9)
    r = np.concatenate([[0.0], recall, [1.0]])
    p = np.concatenate([[1.0], precision, [0.0]])
    p = np.maximum.accumulate(p[::-1])[::-1]
    return float(np.sum((r[1:] - r[:-1]) * p[1:]))


def prf_at(scores, tps, n_gt, threshold: float) -> dict:
    keep = scores >= threshold
    tp = int(tps[keep].sum())
    fp = int(keep.sum() - tp)
    p = tp / (tp + fp) if tp + fp else 0.0
    r = tp / n_gt if n_gt else 0.0
    f1 = 2 * p * r / (p + r) if p + r else 0.0
    return {"precision": round(p, 4), "recall": round(r, 4), "f1": round(f1, 4), "tp": tp, "fp": fp, "fn": n_gt - tp}


def sweep_thresholds(data) -> dict[str, float]:
    """TID6 step 1: per-class threshold with the best F1 on the calibration split."""
    out = {}
    for cls, name in enumerate(VEHICLE_PROMPTS):
        scores, tps, n_gt = match_class(data, cls)
        out[name] = max(SWEEP, key=lambda t: (prf_at(scores, tps, n_gt, t)["f1"], -t))
    return out


def evaluate(data, thresholds: dict[str, float] | None = None) -> dict:
    """TID6 steps 2-4: per-class metrics at the chosen thresholds, AP50 and mAP50, checked against Table 78."""
    thresholds = thresholds or {n: 0.25 for n in VEHICLE_PROMPTS}
    classes, aps = {}, []
    for cls, name in enumerate(VEHICLE_PROMPTS):
        scores, tps, n_gt = match_class(data, cls)
        m = prf_at(scores, tps, n_gt, thresholds[name])
        ap = average_precision(scores, tps, n_gt)
        if n_gt:
            aps.append(ap)
        tp_, tr_, tf_ = TARGETS[name]
        classes[name] = {**m, "ap50": round(ap, 4), "instances": n_gt, "threshold": thresholds[name],
                         "meetsTarget": m["precision"] >= tp_ and m["recall"] >= tr_ and m["f1"] >= tf_}
    map50 = float(np.mean(aps)) if aps else 0.0
    return {"classes": classes, "map50": round(map50, 4), "map50MeetsTarget": map50 >= MAP50_TARGET,
            "images": len(data), "iouThreshold": IOU_THRESHOLD}


def confusion_matrix(data, thresholds: dict[str, float]) -> dict:
    """TID8: rows = true class, columns = predicted class (any class, IoU >= 0.5) or 'missed'."""
    names = list(VEHICLE_PROMPTS)
    m = {t: defaultdict(int) for t in names}
    for gts, preds in data.values():
        kept = [p for p in preds if p[0] < len(names) and p[2] >= thresholds[names[p[0]]]]
        used = [False] * len(kept)
        for c, gb, _ in gts:
            best, best_j = 0.0, -1
            for j, (_, pb, _) in enumerate(kept):
                if not used[j]:
                    v = iou(gb, pb)
                    if v > best:
                        best, best_j = v, j
            if best >= IOU_THRESHOLD:
                used[best_j] = True
                m[names[c]][names[kept[best_j][0]]] += 1
            else:
                m[names[c]]["missed"] += 1
    return {t: dict(row) for t, row in m.items()}


def write_predictions(model_path: str, images_dir: str, out_dir: str, device: str = "intel:gpu", imgsz: int = 480) -> int:
    """Runs pretrained YOLOE on every image and writes YOLO prediction files (low confidence floor for the sweep)."""
    import cv2

    from .detector import YoloeDetector

    det = YoloeDetector(model_path, device, imgsz, conf=0.05)
    index = {n: i for i, n in enumerate(VEHICLE_PROMPTS)}
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    n = 0
    for img_path in sorted(p for p in Path(images_dir).iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png"}):
        img = cv2.imread(str(img_path))
        h, w = img.shape[:2]
        result = det.model.predict(img, imgsz=imgsz, conf=0.05, device=det.device, verbose=False)[0]
        lines = []
        for (x1, y1, x2, y2), conf, c in zip(result.boxes.xyxy.tolist(), result.boxes.conf.tolist(), result.boxes.cls.int().tolist()):
            name = det.names[c]
            if name in index:
                lines.append(f"{index[name]} {(x1 + x2) / 2 / w:.6f} {(y1 + y2) / 2 / h:.6f} {(x2 - x1) / w:.6f} {(y2 - y1) / h:.6f} {conf:.4f}")
        (out / f"{img_path.stem}.txt").write_text("\n".join(lines), encoding="utf-8")
        n += 1
    return n


def markdown(report: dict) -> str:
    lines = ["| Class | Instances | Threshold | Precision | Recall | F1 | AP50 | Target met |", "|---|---|---|---|---|---|---|---|"]
    for name, c in report["classes"].items():
        lines.append(f"| {name} | {c['instances']} | {c['threshold']:.2f} | {c['precision']:.3f} | {c['recall']:.3f} | "
                     f"{c['f1']:.3f} | {c['ap50']:.3f} | {'yes' if c['meetsTarget'] else 'no'} |")
    lines.append(f"\nmAP50 = {report['map50']:.3f} (target >= {MAP50_TARGET}; {'met' if report['map50MeetsTarget'] else 'not met'})")
    return "\n".join(lines)


def main(argv=None) -> None:
    p = argparse.ArgumentParser(prog="python -m tos_worker.evaluation")
    p.add_argument("--labels", help="ground-truth label directory")
    p.add_argument("--predictions", required=True, help="prediction directory (read, or written with --predict)")
    p.add_argument("--predict", metavar="IMAGES", help="run YOLOE on this image directory first")
    p.add_argument("--model", default="yoloe-11s-seg_openvino_model")
    p.add_argument("--device", default="intel:gpu", help="intel:gpu | intel:cpu | cuda:0")
    p.add_argument("--imgsz", type=int, default=480)
    p.add_argument("--thresholds", help="JSON file with per-class thresholds (from --sweep)")
    p.add_argument("--sweep", action="store_true", help="choose per-class thresholds on this (calibration) split")
    p.add_argument("--out", help="write the JSON report here")
    p.add_argument("--images", help="image folder (needed for --min-pixels)")
    p.add_argument("--min-pixels", type=float, help="ignore boxes smaller than this area, e.g. 1024 = COCO medium+large")
    a = p.parse_args(argv)
    if a.predict:
        print(f"wrote predictions for {write_predictions(a.model, a.predict, a.predictions, a.device, a.imgsz)} images")
        if not a.labels:
            return
    if not a.labels:
        p.error("--labels is required to evaluate")
    data = load_dataset(a.labels, a.predictions)
    if a.min_pixels:
        data = filter_min_size(data, image_sizes(a.images), a.min_pixels)
    if a.sweep:
        print(json.dumps(sweep_thresholds(data), indent=2))
        return
    thresholds = json.loads(Path(a.thresholds).read_text()) if a.thresholds else None
    report = evaluate(data, thresholds)
    report["confusion"] = confusion_matrix(data, {n: c["threshold"] for n, c in report["classes"].items()})
    if a.out:
        Path(a.out).write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(markdown(report))


if __name__ == "__main__":
    main()

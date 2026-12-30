"""Builds the TID6/TID8 evaluation set from COCO 2017 human annotations (evaluation only, never training).

COCO covers four of the five TOS vehicle classes (car, motorcycle, bus, truck); auto rickshaw has no COCO category.
All val2017 images containing those classes are used, plus enough train2017 images to give every class at least
`--min-test` instances in the held-out test split. Crowd regions are skipped. Labels are written in YOLO format with
TOS class ids (0 car, 1 motorcycle, 2 bus, 3 truck), split by image into 20% calibration and 80% test.

    python -m tos_worker.coco_eval_set --annotations ../../tos-eval/annotations --out ../../tos-eval/coco
Images are downloaded from images.cocodataset.org (annotations CC BY 4.0; images under their Flickr licences).
"""
from __future__ import annotations

import argparse
import json
import random
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

COCO_TO_TOS = {3: 0, 4: 1, 6: 2, 8: 3}           # car, motorcycle, bus, truck
TOS_NAMES = ["car", "motorcycle", "bus", "truck"]
CALIBRATION_SHARE = 0.20


def load(path: Path) -> tuple[dict, dict]:
    data = json.loads(path.read_text(encoding="utf-8"))
    images = {im["id"]: im for im in data["images"]}
    boxes: dict[int, list] = {}
    for a in data["annotations"]:
        if a["category_id"] in COCO_TO_TOS and not a.get("iscrowd"):
            boxes.setdefault(a["image_id"], []).append((COCO_TO_TOS[a["category_id"]], a["bbox"]))
    return images, boxes


def yolo_lines(img: dict, anns: list) -> str:
    w, h = img["width"], img["height"]
    return "\n".join(f"{c} {(x + bw / 2) / w:.6f} {(y + bh / 2) / h:.6f} {bw / w:.6f} {bh / h:.6f}" for c, (x, y, bw, bh) in anns)


def select(val, train, min_test: int, seed: int = 6, min_images: int = 0) -> list[tuple[str, dict, list]]:
    """All val images with vehicles, then train images for classes still short of min_test in the test split, then
    further random train images with vehicles until there are at least min_images (TID6 asks for >= 2,000)."""
    chosen = [("val2017", val[0][i], b) for i, b in val[1].items()]
    need = min_test / (1 - CALIBRATION_SHARE)
    counts = Counter(c for *_, b in chosen for c, _ in b)
    rng = random.Random(seed)
    train_ids = list(train[1])
    rng.shuffle(train_ids)
    for i in train_ids:
        short = [c for c in range(4) if counts[c] < need]
        if not short:
            break
        b = train[1][i]
        if any(c in short for c, _ in b):
            chosen.append(("train2017", train[0][i], b))
            counts.update(c for c, _ in b)
    used = {img["id"] for _, img, _ in chosen}
    for i in train_ids:
        if len(chosen) >= min_images:
            break
        if i not in used:
            chosen.append(("train2017", train[0][i], train[1][i]))
    return chosen


def build(annotations: Path, out: Path, min_test: int = 330, workers: int = 16, seed: int = 6, min_images: int = 2050) -> dict:
    val = load(annotations / "instances_val2017.json")
    train = load(annotations / "instances_train2017.json")
    chosen = select(val, train, min_test, seed, min_images)
    random.Random(seed).shuffle(chosen)
    n_cal = round(len(chosen) * CALIBRATION_SHARE)
    splits = {"calib": chosen[:n_cal], "test": chosen[n_cal:]}
    jobs = []
    for split, items in splits.items():
        (out / split / "images").mkdir(parents=True, exist_ok=True)
        (out / split / "labels").mkdir(parents=True, exist_ok=True)
        for subset, img, anns in items:
            stem = Path(img["file_name"]).stem
            (out / split / "labels" / f"{stem}.txt").write_text(yolo_lines(img, anns), encoding="utf-8")
            target = out / split / "images" / img["file_name"]
            if not target.exists():
                jobs.append((f"http://images.cocodataset.org/{subset}/{img['file_name']}", target))
    with ThreadPoolExecutor(workers) as pool:
        list(pool.map(lambda j: urllib.request.urlretrieve(*j), jobs))
    summary = {s: {"images": len(items), "instances": dict(zip(TOS_NAMES, [sum(1 for *_, b in items for c, _ in b if c == k) for k in range(4)]))}
               for s, items in splits.items()}
    (out / "summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    return summary


def main(argv=None) -> None:
    p = argparse.ArgumentParser(prog="python -m tos_worker.coco_eval_set")
    p.add_argument("--annotations", required=True, type=Path)
    p.add_argument("--out", required=True, type=Path)
    p.add_argument("--min-test", type=int, default=330)
    p.add_argument("--min-images", type=int, default=2050)
    a = p.parse_args(argv)
    print(json.dumps(build(a.annotations, a.out, a.min_test, min_images=a.min_images), indent=1))


if __name__ == "__main__":
    main()

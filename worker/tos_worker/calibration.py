"""Camera calibration (Algorithm 11, S2-4a): lane polygons, stop lines, homography and validation.

A camera config is a JSON file:
{
  "cameraId": "CAM-001-N", "intersectionId": "INT-001",
  "lanes": [{"id": "N1", "phase": "NS", "polygon": [[x, y], ...], "stopLine": [[x, y], [x, y]],
             "capacity": 6}],
  "reference": {"imagePoints": [[u, v], ...], "groundPoints": [[x_m, y_m], ...]},   # >= 4 points, optional
  "check": {"imagePoints": [...], "groundPoints": [...]}                               # >= 2 points, optional
}
`fit` adds "H", "errorNearM", "errorFarM" and "status" (CALIBRATED / FAILED). Without reference points the camera
stays UNCALIBRATED and lanes use image-relative positions (dashboard display and indicative counts only).
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

NEAR_LIMIT_M = 40.0      # check points within 40 m of the stop line ...
NEAR_MAX_ERR_M = 0.5     # ... must be within 0.5 m
FAR_MAX_ERR_M = 1.5      # beyond 40 m: within 1.5 m


def fit_homography(image_points, ground_points) -> np.ndarray:
    import cv2

    img = np.asarray(image_points, dtype=np.float64)
    gnd = np.asarray(ground_points, dtype=np.float64)
    if len(img) < 4 or len(img) != len(gnd):
        raise ValueError("need at least 4 matching image/ground points")
    H, _mask = cv2.findHomography(img, gnd, cv2.RANSAC, 0.5)
    if H is None:
        raise ValueError("points are degenerate (collinear?)")
    return H


def project(H, points) -> np.ndarray:
    pts = np.asarray(points, dtype=np.float64).reshape(-1, 2)
    homog = np.hstack([pts, np.ones((len(pts), 1))]) @ np.asarray(H).T
    return homog[:, :2] / homog[:, 2:3]


def validate(H, check_image, check_ground) -> dict:
    """Step 7: error on check points not used for fitting."""
    est = project(H, check_image)
    gnd = np.asarray(check_ground, dtype=np.float64)
    err = np.linalg.norm(est - gnd, axis=1)
    near = err[np.abs(gnd[:, 1]) <= NEAR_LIMIT_M]
    far = err[np.abs(gnd[:, 1]) > NEAR_LIMIT_M]
    e_near = float(near.max()) if len(near) else 0.0
    e_far = float(far.max()) if len(far) else 0.0
    ok = e_near <= NEAR_MAX_ERR_M and e_far <= FAR_MAX_ERR_M
    return {"errorNearM": round(e_near, 3), "errorFarM": round(e_far, 3), "status": "CALIBRATED" if ok else "FAILED"}


def fit_config(cfg: dict) -> dict:
    ref = cfg.get("reference")
    if not ref:
        return {**cfg, "H": None, "status": "UNCALIBRATED"}
    H = fit_homography(ref["imagePoints"], ref["groundPoints"])
    out = {**cfg, "H": [round(v, 9) for v in H.flatten().tolist()]}
    check = cfg.get("check")
    if check and len(check.get("imagePoints", [])) >= 2:
        out.update(validate(H, check["imagePoints"], check["groundPoints"]))
    else:
        out.update({"errorNearM": None, "errorFarM": None, "status": "FAILED"})  # validation is required
    return out


def load_config(path: str | Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def homography_of(cfg: dict) -> np.ndarray | None:
    H = cfg.get("H")
    return np.asarray(H, dtype=np.float64).reshape(3, 3) if H and cfg.get("status") == "CALIBRATED" else None


def save_reference_frame(video: str, out: str, frame_no: int = 0, grid: int = 80) -> None:
    """Saves a reference snapshot with a pixel grid, used to read off polygon and point coordinates."""
    import cv2

    cap = cv2.VideoCapture(video)
    cap.set(cv2.CAP_PROP_POS_FRAMES, frame_no)
    ok, img = cap.read()
    cap.release()
    if not ok:
        raise SystemExit(f"cannot read frame {frame_no} from {video}")
    h, w = img.shape[:2]
    for x in range(0, w, grid):
        cv2.line(img, (x, 0), (x, h), (0, 255, 255), 1)
        cv2.putText(img, str(x), (x + 2, 14), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 255, 255), 1)
    for y in range(0, h, grid):
        cv2.line(img, (0, y), (w, y), (0, 255, 255), 1)
        cv2.putText(img, str(y), (2, y - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 255, 255), 1)
    cv2.imwrite(out, img)


def draw_overlay(video: str, cfg: dict, out: str, frame_no: int = 0) -> None:
    """Draws the configured lane polygons and stop lines on a frame so they can be checked by eye."""
    import cv2

    cap = cv2.VideoCapture(video)
    cap.set(cv2.CAP_PROP_POS_FRAMES, frame_no)
    ok, img = cap.read()
    cap.release()
    if not ok:
        raise SystemExit(f"cannot read frame {frame_no} from {video}")
    for lane in cfg["lanes"]:
        poly = np.asarray(lane["polygon"], dtype=np.int32)
        cv2.polylines(img, [poly], True, (0, 200, 255), 2)
        cv2.putText(img, lane["id"], tuple(int(v) for v in poly.mean(axis=0)), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 200, 255), 2)
        if lane.get("stopLine"):
            a, b = (tuple(int(v) for v in p) for p in lane["stopLine"])
            cv2.line(img, a, b, (0, 0, 255), 3)
    cv2.imwrite(out, img)


def main(argv=None) -> None:
    p = argparse.ArgumentParser(prog="python -m tos_worker.calibration", description="Camera calibration tool (Algorithm 11)")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("snapshot", help="save a gridded reference frame")
    s.add_argument("video"); s.add_argument("out"); s.add_argument("--frame", type=int, default=0)
    o = sub.add_parser("overlay", help="draw configured lanes on a frame")
    o.add_argument("video"); o.add_argument("config"); o.add_argument("out"); o.add_argument("--frame", type=int, default=0)
    f = sub.add_parser("fit", help="fit and validate the homography, writing the result into the config")
    f.add_argument("config")
    a = p.parse_args(argv)
    if a.cmd == "snapshot":
        save_reference_frame(a.video, a.out, a.frame)
    elif a.cmd == "overlay":
        draw_overlay(a.video, load_config(a.config), a.out, a.frame)
    else:
        out = fit_config(load_config(a.config))
        Path(a.config).write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
        print(f"{out.get('cameraId')}: {out['status']} (near {out.get('errorNearM')} m, far {out.get('errorFarM')} m)")


if __name__ == "__main__":
    main()

"""Reproducible model setup (S2-1): download the pretrained YOLOE checkpoint, set the prompts and export to OpenVINO.

    python -m tos_worker.export_model --weights yoloe-11s-seg.pt --prompt-set default --imgsz 480 --out ../tos-models

Ultralytics downloads the official checkpoint on first use. The text embeddings are baked into the export, so the
worker needs no text encoder at run time. yoloe-11s is used because this project has no NVIDIA GPU; yoloe-11l-seg.pt
(the Version 6.1 choice) works with the same command where a GPU is available.
"""
from __future__ import annotations

import argparse
import shutil
import tempfile
from pathlib import Path

from .prompts import PROMPT_SETS, prompt_list


def write_calibration_yaml(frames_dir: str, out: Path, prompts: list[str]) -> Path:
    """Dataset description for INT8 calibration: unlabelled frames from our own clips (no training happens)."""
    out.write_text("path: " + str(Path(frames_dir).resolve().parent).replace("\\", "/") + "\n"
                   f"train: {Path(frames_dir).name}\nval: {Path(frames_dir).name}\n"
                   "names:\n" + "".join(f"  {i}: {p}\n" for i, p in enumerate(prompts)), encoding="utf-8")
    return out


def export(weights: str, prompt_set: str, imgsz: int, out_dir: str, half: bool = False,
           int8_frames: str | None = None) -> Path:
    from ultralytics import YOLOE

    prompts = prompt_list(prompt_set)
    # Ultralytics writes the export next to the weights, so work on a copy to never overwrite an existing export.
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp) / Path(weights).name
        shutil.copy(weights, work)
        model = YOLOE(str(work))
        model.set_classes(prompts, model.get_text_pe(prompts))
        kwargs = {"format": "openvino", "imgsz": imgsz, "half": half}
        if int8_frames:   # post-training INT8 quantisation (NNCF), calibrated on unlabelled frames - not training
            kwargs.update(int8=True, data=str(write_calibration_yaml(int8_frames, Path(tmp) / "calib.yaml", prompts)))
        exported = Path(model.export(**kwargs))
        suffix = "".join(s for s in ([f"-{prompt_set}"] if prompt_set != "default" else []) +
                         ([f"-{imgsz}"] if imgsz != 480 else []) + (["-int8"] if int8_frames and "int8" not in exported.name else []))
        target = Path(out_dir) / f"{exported.name}{suffix}"
        if target.exists():
            shutil.rmtree(target)
        shutil.move(str(exported), target)
    return target


def main(argv=None) -> None:
    p = argparse.ArgumentParser(prog="python -m tos_worker.export_model")
    p.add_argument("--weights", default="yoloe-11s-seg.pt")
    p.add_argument("--prompt-set", default="default", choices=sorted(PROMPT_SETS))
    p.add_argument("--imgsz", type=int, default=480)
    p.add_argument("--out", default=".")
    p.add_argument("--half", action="store_true", help="FP16 weights (GPU targets)")
    p.add_argument("--int8-frames", help="folder of unlabelled frames for INT8 calibration")
    a = p.parse_args(argv)
    print(f"exported {export(a.weights, a.prompt_set, a.imgsz, a.out, a.half, a.int8_frames)} "
          f"with prompts {prompt_list(a.prompt_set)}")


if __name__ == "__main__":
    main()

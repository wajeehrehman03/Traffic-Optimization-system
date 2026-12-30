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


def export(weights: str, prompt_set: str, imgsz: int, out_dir: str, half: bool = False) -> Path:
    from ultralytics import YOLOE

    prompts = prompt_list(prompt_set)
    # Ultralytics writes the export next to the weights, so work on a copy to never overwrite an existing export.
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp) / Path(weights).name
        shutil.copy(weights, work)
        model = YOLOE(str(work))
        model.set_classes(prompts, model.get_text_pe(prompts))
        exported = Path(model.export(format="openvino", imgsz=imgsz, half=half))
        target = Path(out_dir) / (exported.name if prompt_set == "default" else f"{exported.name}-{prompt_set}")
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
    a = p.parse_args(argv)
    print(f"exported {export(a.weights, a.prompt_set, a.imgsz, a.out, a.half)} with prompts {prompt_list(a.prompt_set)}")


if __name__ == "__main__":
    main()

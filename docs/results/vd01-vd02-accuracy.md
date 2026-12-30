# VD-01 / VD-02: detection accuracy (TID6, TID8), measured 30 Dec 2026

## Evaluation set

The planned set (>= 2,000 labelled frames from >= 4 local cameras) does not exist, and nobody in the team labelled
frames. Instead the detector was evaluated against **human annotations from COCO 2017** (annotations CC BY 4.0,
images under their Flickr licences), built reproducibly by `python -m tos_worker.coco_eval_set`:

| Split | Images | car | motorcycle | bus | truck |
|---|---|---|---|---|---|
| Calibration (20%, threshold sweep only) | 410 | 1,030 | 184 | 138 | 207 |
| Held-out test (80%, all reported metrics) | 1,640 | 3,863 | 825 | 538 | 844 |

- All 2017 val images containing a car, motorcycle, bus or truck, plus train images until every class has more than
  300 test instances and the set has 2,050 images; crowd regions are skipped. Evaluation only - the model never
  saw these labels.
- **Auto rickshaw is not evaluated**: COCO has no such category, and no freely downloadable human-labelled source was
  found (IDD, Dhaka-AI and Roboflow sets require registration; one Hugging Face "sample" contained no labels).
- COCO photographs are not CCTV views: many vehicles are tiny, distant, partly hidden or seen from unusual angles.
  Results are therefore reported for all objects and by object size (COCO convention: medium + large = at least
  32 x 32 px; large = at least 96 x 96 px). Vehicles inside a camera's lane zones are mostly medium or large.
- Procedure as in TID6: per-class thresholds swept from 0.20 to 0.60 on the calibration split (best F1), then the test
  split matched at IoU >= 0.5; precision, recall, F1, AP50 and mAP50 per class (`tos_worker.evaluation`).

## Results: deployed model (yoloe-11s-seg, OpenVINO, laptop Iris Xe)

All objects, 480 px input (`accuracy/report-480-0.json`):

| Class | Test instances | Threshold | Precision | Recall | F1 | AP50 | Table 78 target (P / R) | Met |
|---|---|---|---|---|---|---|---|---|
| Car | 3,863 | 0.20 | 0.774 | 0.418 | 0.542 | 0.477 | 0.90 / 0.85 | No |
| Motorcycle | 825 | 0.20 | 0.747 | 0.569 | 0.646 | 0.609 | 0.80 / 0.75 | No |
| Bus | 538 | 0.45 | 0.829 | 0.656 | 0.732 | 0.737 | 0.85 / 0.80 | No |
| Truck | 844 | 0.20 | 0.615 | 0.333 | 0.432 | 0.332 | 0.85 / 0.80 | No |
| **mAP50** | | | | | | **0.539** | >= 0.70 | No |

By object size, 480 px (`accuracy/report-480-1024.json`, `accuracy/report-480-9216.json`):

| Objects | car P / R | motorcycle P / R | bus P / R | truck P / R | mAP50 |
|---|---|---|---|---|---|
| All | 0.77 / 0.42 | 0.75 / 0.57 | 0.83 / 0.66 | 0.61 / 0.33 | 0.539 |
| >= 32 x 32 px (medium + large) | 0.80 / 0.60 | 0.80 / 0.60 | 0.84 / 0.71 | 0.63 / 0.40 | 0.619 |
| >= 96 x 96 px (large) | 0.80 / 0.68 | **0.81 / 0.75** | **0.88 / 0.84** | 0.75 / 0.49 | **0.713** |

For large objects, motorcycle and bus meet their Table 78 targets and mAP50 reaches the 0.70 target; car falls short
on both precision and recall; truck is clearly the weakest class.

Input size (speed trade-off for four cameras, `vd03-performance.md`):

| Input px | mAP50, all objects | mAP50, >= 32 x 32 px |
|---|---|---|
| 480 | 0.539 | 0.619 |
| 384 | 0.506 | 0.594 |
| 320 | 0.450 | 0.542 |

## Results: Version 6.1 model (yoloe-11l-seg, 640 px, FP16) on the reference GPU

Run in Google Colab on an NVIDIA Tesla T4 (benchmark/evaluation only), same evaluation set and procedure (the set
is rebuilt there by the same script from the official COCO files). Thresholds again swept on the calibration split.

| Class | Test instances | Threshold | Precision | Recall | F1 | AP50 | Met |
|---|---|---|---|---|---|---|---|
| Car | 3,863 | 0.20 | 0.786 | 0.530 | 0.633 | 0.612 | No |
| Motorcycle | 825 | 0.25 | 0.812 | 0.659 | 0.728 | 0.731 | No |
| Bus | 538 | 0.40 | 0.865 | 0.740 | 0.798 | 0.797 | No (recall) |
| Truck | 844 | 0.20 | 0.636 | 0.357 | 0.457 | 0.356 | No |
| **mAP50** | | | | | | **0.624** | No |

| Objects | car P / R | motorcycle P / R | bus P / R | truck P / R | mAP50 |
|---|---|---|---|---|---|
| All | 0.79 / 0.53 | 0.81 / 0.66 | 0.87 / 0.74 | 0.64 / 0.36 | 0.624 |
| >= 32 x 32 px (medium + large) | 0.81 / 0.67 | 0.85 / 0.71 | 0.88 / 0.78 | 0.67 / 0.39 | 0.680 |

The larger model gains 0.06-0.09 mAP50 over the deployed small model (0.539 -> 0.624 on all objects, 0.619 -> 0.680
on medium + large objects), mostly through recall; bus precision meets its target and bus recall (0.78) is just
below 0.80. Truck AP50 is barely better (0.332 -> 0.356): truck is a weakness of the pretrained prompts, not of
model size.

## TID8: confusion between categories and prompt variants

Confusion on the test split at the chosen thresholds, 480 px, all objects (rows = true class; columns = what the
detector reported at IoU >= 0.5, or "missed"):

| True \ detected | car | motorcycle | bus | truck | auto rickshaw | missed |
|---|---|---|---|---|---|---|
| car (3,863) | 1,595 | 8 | 6 | 57 | 5 | 2,192 |
| motorcycle (825) | 7 | 466 | - | - | - | 352 |
| bus (538) | 3 | - | 341 | 35 | 1 | 158 |
| truck (844) | 115 | - | 28 | 247 | 12 | 442 |

- The dominant error is **missed** objects (mostly small or occluded), not wrong classes.
- Real confusions: truck -> car (115), car -> truck (57), bus -> truck (35), truck -> bus (28). Motorcycle is
  almost never confused with anything; auto-rickshaw false positives are rare (23 in total).
- Prompt variants for the weak truck class ("truck", "lorry", "pickup truck", reported as truck;
  `accuracy/report-480v.json`): truck AP50 0.332 -> 0.361, recall 0.33 -> 0.37, precision 0.61 -> 0.52, truck -> car
  103 instead of 115; mAP50 0.539 -> 0.544. A small gain; the variant wording is available as `PROMPT_SET=variants`.

## Against the test cases

| Test | Criterion | Result | Status |
|---|---|---|---|
| TID6 | Per-class P/R targets of Table 78 on the held-out split | Not met for any class on all objects; met for motorcycle and bus on large objects | **Not met** (measured, reported) |
| TID6 | mAP50 >= 0.70 | yoloe-11s (deployed): 0.539 all, 0.619 medium + large, 0.713 large; yoloe-11l (V6.1 model, T4): 0.624 all, 0.680 medium + large | **Not met** overall; met for large objects |
| TID8 | Per-class recall and confusion matrix; prompt variants for weak classes; weak classes documented | Done for car, motorcycle, bus, truck; weak class: truck (and small cars) | **Done** for four classes |
| TID6/TID8 | Auto rickshaw | No human-labelled data available | **Not evaluated** |

## Limitations

- COCO is a general photo dataset, not local CCTV footage; field accuracy on fixed cameras with lane zones near the
  stop line is likely closer to the medium/large figures, but this is not measured.
- The deployed small model runs at 480 px on the laptop; the Version 6.1 model (yoloe-11l-seg at 640 px) was
  evaluated on the Colab T4 and is about 0.08 mAP50 better, but needs a GPU to run in real time.
- As specified for this project, the detector was not trained or fine-tuned; fine-tuning on local data is future work.

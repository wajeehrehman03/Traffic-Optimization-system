import json

import pytest

from tos_worker.evaluation import (average_precision, confusion_matrix, evaluate, iou, load_dataset, main,
                                   match_class, sweep_thresholds)

CAR, MOTO, BUS, TRUCK, RICK = range(5)
B1, B2, B3 = (0.2, 0.2, 0.1, 0.1), (0.6, 0.6, 0.2, 0.2), (0.8, 0.2, 0.1, 0.1)


def test_iou():
    assert iou(B1, B1) == pytest.approx(1.0)
    assert iou(B1, B3) == 0.0
    assert iou((0.5, 0.5, 0.2, 0.2), (0.55, 0.5, 0.2, 0.2)) == pytest.approx(0.6, abs=1e-6)  # overlap 0.03, union 0.05


def test_perfect_predictions_score_one():
    data = {"a": ([(CAR, B1, 1), (BUS, B2, 1)], [(CAR, B1, 0.9), (BUS, B2, 0.8)])}
    r = evaluate(data)
    assert r["classes"]["car"] == {"precision": 1.0, "recall": 1.0, "f1": 1.0, "tp": 1, "fp": 0, "fn": 0, "ap50": 1.0,
                                   "instances": 1, "threshold": 0.25, "meetsTarget": True}
    assert r["map50"] == 1.0 and r["map50MeetsTarget"]


def test_false_positive_miss_and_duplicate_detection():
    # Image a: car found + duplicate box on the same car; image b: car missed, a spurious car elsewhere.
    data = {"a": ([(CAR, B1, 1)], [(CAR, B1, 0.9), (CAR, B1, 0.7)]),
            "b": ([(CAR, B2, 1)], [(CAR, B3, 0.6)])}
    car = evaluate(data)["classes"]["car"]
    assert (car["tp"], car["fp"], car["fn"]) == (1, 2, 1)
    assert car["precision"] == pytest.approx(1 / 3, abs=1e-4) and car["recall"] == 0.5
    assert car["meetsTarget"] is False


def test_average_precision_all_point_interpolation():
    data = {"a": ([(CAR, B1, 1), (CAR, B2, 1)], [(CAR, B1, 0.9), (CAR, B3, 0.8), (CAR, B2, 0.7)])}
    scores, tps, n = match_class(data, CAR)
    # PR points: (0.5, 1.0), (0.5, 0.5), (1.0, 0.667) -> AP = 0.5 * 1.0 + 0.5 * 0.667
    assert average_precision(scores, tps, n) == pytest.approx(0.5 + 0.5 * 2 / 3, abs=1e-6)


def test_classes_without_instances_are_left_out_of_map():
    data = {"a": ([(CAR, B1, 1)], [(CAR, B1, 0.9)])}
    r = evaluate(data)
    assert r["classes"]["auto rickshaw"]["instances"] == 0
    assert r["map50"] == 1.0


def test_threshold_sweep_picks_best_f1_per_class():
    # Low-confidence predictions are all wrong, so a higher threshold improves F1 for cars.
    data = {"a": ([(CAR, B1, 1)], [(CAR, B1, 0.55), (CAR, B2, 0.3), (CAR, B3, 0.25)])}
    t = sweep_thresholds(data)
    assert 0.3 < t["car"] <= 0.55


def test_confusion_matrix_shows_cross_class_errors():
    data = {"a": ([(BUS, B1, 1), (MOTO, B2, 1), (RICK, B3, 1)], [(TRUCK, B1, 0.9), (MOTO, B2, 0.9)])}
    m = confusion_matrix(data, {n: 0.25 for n in ("car", "motorcycle", "bus", "truck", "auto rickshaw")})
    assert m["bus"] == {"truck": 1}
    assert m["motorcycle"] == {"motorcycle": 1}
    assert m["auto rickshaw"] == {"missed": 1}


def test_cli_reads_yolo_files_and_writes_report(tmp_path, capsys):
    labels, preds = tmp_path / "labels", tmp_path / "preds"
    labels.mkdir(), preds.mkdir()
    (labels / "f1.txt").write_text("0 0.2 0.2 0.1 0.1\n2 0.6 0.6 0.2 0.2\n")
    (preds / "f1.txt").write_text("0 0.2 0.2 0.1 0.1 0.9\n2 0.6 0.6 0.2 0.2 0.8\n")
    (labels / "f2.txt").write_text("0 0.8 0.2 0.1 0.1\n")              # no prediction file -> missed
    assert len(load_dataset(str(labels), str(preds))) == 2
    out = tmp_path / "report.json"
    main(["--labels", str(labels), "--predictions", str(preds), "--out", str(out)])
    report = json.loads(out.read_text())
    assert report["classes"]["car"]["recall"] == 0.5 and report["classes"]["bus"]["recall"] == 1.0
    assert report["confusion"]["car"] == {"car": 1, "missed": 1}
    assert "| car | 2 |" in capsys.readouterr().out


def test_min_size_filter_drops_small_boxes_on_both_sides():
    from tos_worker.evaluation import filter_min_size
    data = {"a": ([(0, (0.5, 0.5, 0.01, 0.01), 1), (0, (0.2, 0.2, 0.5, 0.5), 1)],
                  [(0, (0.5, 0.5, 0.01, 0.01), 0.9), (0, (0.2, 0.2, 0.5, 0.5), 0.8)])}
    out = filter_min_size(data, {"a": (640, 480)}, 1024)
    assert len(out["a"][0]) == 1 and len(out["a"][1]) == 1      # 6 x 5 px boxes removed, 320 x 240 kept

from tos_worker.benchmark import MARKDOWN_HEADER, StageTimer, check_targets, markdown_row, percentile


def test_percentile_nearest_rank():
    values = list(range(1, 101))          # 1..100
    assert percentile(values, 95) == 95
    assert percentile(values, 50) == 50
    assert percentile([7.0], 95) == 7.0
    assert percentile([], 95) == 0.0


def test_stage_timer_summary():
    t = StageTimer()
    for ms in (10, 20, 30, 40):
        t.add("inference", ms)
    s = t.summary()
    assert s["inference"] == {"mean_ms": 25.0, "p95_ms": 40, "n": 4}
    assert s["decode"]["n"] == 0


def _result(inf_mean, inf_p95, fps, e2e):
    stage = lambda m, p: {"mean_ms": m, "p95_ms": p, "n": 10}
    return {"model": "m", "device": "intel:gpu", "imgsz": 480, "streams": 4, "throughput_fps": fps,
            "stages": {"decode": stage(3, 4), "inference": stage(inf_mean, inf_p95), "lanes": stage(0.2, 0.3),
                       "summary": stage(0.1, 0.1), "end_to_end": stage(e2e, e2e + 10)}}


def test_targets_follow_tid9():
    assert all(check_targets(_result(45, 65, 55, 150)).values())
    miss = check_targets(_result(73, 90, 13.6, 80))
    assert miss == {"inference_mean_ms": False, "inference_p95_ms": False, "throughput_fps": False, "end_to_end_mean_ms": True}


def test_markdown_row_has_one_cell_per_header_column():
    row = markdown_row(_result(45, 65, 55, 150))
    assert row.count("|") == MARKDOWN_HEADER.splitlines()[0].count("|")
    assert "45.0 / 65.0" in row

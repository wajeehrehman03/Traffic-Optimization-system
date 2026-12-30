from tos_worker.config import EMERGENCY_PROMPTS, VEHICLE_PROMPTS, WorkerConfig


def test_prompts_cover_five_vehicle_and_three_emergency_classes():
    cfg = WorkerConfig()
    assert len(VEHICLE_PROMPTS) == 5 and len(EMERGENCY_PROMPTS) == 3
    assert cfg.prompts == VEHICLE_PROMPTS + EMERGENCY_PROMPTS


def test_settings_come_from_environment(monkeypatch):
    monkeypatch.setenv("SAMPLE_FPS", "5")
    monkeypatch.setenv("UPLINK_INTERVAL_S", "10")
    cfg = WorkerConfig()
    assert cfg.sample_fps == 5.0 and cfg.uplink_interval_s == 10.0


def test_class_thresholds_can_be_overridden_by_the_sweep_file(tmp_path, monkeypatch):
    import json
    from tos_worker.config import CLASS_WEIGHTS, DEFAULT_CLASS_THRESHOLDS
    f = tmp_path / "thresholds.json"
    f.write_text(json.dumps({"car": 0.45, "bogus": 0.1}))
    monkeypatch.setenv("CLASS_THRESHOLDS_FILE", str(f))
    t = WorkerConfig().class_thresholds
    assert t["car"] == 0.45 and "bogus" not in t and t["bus"] == DEFAULT_CLASS_THRESHOLDS["bus"]
    assert CLASS_WEIGHTS == {"car": 1.0, "motorcycle": 0.5, "auto rickshaw": 0.8, "bus": 2.5, "truck": 2.5}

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

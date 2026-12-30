from tos_worker.pacing import HOLD_FRAMES, AdaptiveSampler


def feed(s, ms, n):
    changes = [r for r in (s.observe(ms) for _ in range(n)) if r is not None]
    return changes


def test_stays_at_target_when_processing_fits_the_budget():
    s = AdaptiveSampler(10)
    assert feed(s, 40, 200) == [] and s.fps == 10


def test_steps_down_when_too_slow_and_back_up_with_headroom():
    s = AdaptiveSampler(10)
    assert feed(s, 130, 3 * HOLD_FRAMES) == [7.5, 5.0]   # 130 ms is over 90% of the 100 ms and 133 ms budgets
    assert s.fps == 5.0
    assert feed(s, 40, 3 * HOLD_FRAMES) == [7.5, 10.0]   # 40 ms < 60% of the higher budgets
    assert s.changes == [(10.0, 7.5), (7.5, 5.0), (5.0, 7.5), (7.5, 10.0)]


def test_waits_between_changes():
    s = AdaptiveSampler(10)
    assert feed(s, 200, HOLD_FRAMES - 1) == []
    assert feed(s, 200, 1) == [7.5]


def test_lower_target_limits_the_steps():
    s = AdaptiveSampler(5)
    assert s.steps == (5.0,) and feed(s, 500, 100) == []

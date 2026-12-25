"""Loss formula, priority, Verified conditions, detector."""
import numpy as np
import pytest

from app.detection import robust_baseline
from app.finance import estimate_loss, gas_volume_m3
from app.priority import WEIGHTS, PriorityInput, level, score
from app.verification import evaluate


def test_loss_reference_example():
    # 10 kg/h × 24 h = 240 kg; 240 / (0.717 × 0.9) = 371.92 m³; × 0.5 = 185.96
    r = estimate_loss(10, 24, 0.9, 0.5, 0.3)
    assert r.mass_kg == 240
    assert r.volume_m3 == pytest.approx(371.920, abs=0.001)
    assert r.base == pytest.approx(185.960, abs=0.001)
    assert r.minimum == pytest.approx(130.172, abs=0.001)
    assert r.maximum == pytest.approx(241.748, abs=0.001)


def test_loss_zero_and_invalid():
    assert estimate_loss(0, 24, 0.9, 0.5, 0.3).base == 0
    for args in [(10, 24, 0), (10, 24, 1.1), (-1, 24, 0.9), (1, -1, 0.9)]:
        with pytest.raises(ValueError):
            gas_volume_m3(*args)
    with pytest.raises(ValueError):
        estimate_loss(1, 1, 0.9, 1, 1)


def test_priority_bounds_and_weights():
    assert list(WEIGHTS.values()) == [20, 20, 20, 10, 10, 10, 10]
    top, lvl, factors = score(PriorityInput(1e6, 1e9, 1, 1e6, 1e4, 1, 99, 0))
    assert (top, lvl) == (100, "Critical")
    assert sum(f["max"] for f in factors) == 100
    assert score(PriorityInput(0, 0, 0, 0, 0, 0, 0, 1e9))[:2] == (0, "Low")


def test_priority_hand_calculated():
    # 50/100→10; 2500/5000→10; (0.5·0.8+0.5·0.5)·20→13; 36/72→5; 0.6→6; 1/2→5; 1−5000/20000→7.5
    total, lvl, _ = score(PriorityInput(50, 2500, 0.8, 250, 36, 0.6, 1, 5000))
    assert total == pytest.approx(56.5)
    assert lvl == "High"


@pytest.mark.parametrize("value,expected", [
    (75, "Critical"), (74.9, "High"), (50, "High"), (49.9, "Medium"), (25, "Medium"), (24.9, "Low")])
def test_priority_levels(value, expected):
    assert level(value) == expected


@pytest.mark.parametrize("args,expected", [
    ((True, 48, 24, False, 0.95), True),
    ((True, 24, 24, False, 0.80), True),
    ((True, 23, 24, False, 0.95), False),   # too few readings
    ((True, 48, 23.5, False, 0.95), False),  # period too short
    ((True, 48, 48, True, 0.95), False),    # repeat anomaly
    ((True, 48, 48, False, 0.79), False),   # reduction too small
    ((True, 0, 0, False, None), False),     # no data
    ((False, 48, 48, False, 0.95), False),  # repair still open
])
def test_verified_conditions(args, expected):
    assert evaluate(*args)[0] is expected


def test_baseline_ignores_leak():
    rng = np.random.default_rng(1)
    x = rng.normal(10, 0.5, 1000)
    x[700:] += 100
    base, _ = robust_baseline(x)
    assert base == pytest.approx(10, abs=0.2)

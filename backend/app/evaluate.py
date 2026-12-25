"""Evaluates the detector on separate synthetic months that differ from the demo data.

Run: python -m app.evaluate. The result is saved to assets/holdout_metrics.json.
"""
import json

import numpy as np
import pandas as pd

from .db import ROOT
from .detection import detect, event_metrics, point_metrics
from .simulator import SPECS, Leak, dataset

SEEDS = [101, 202, 303, 404, 505]


def random_leaks(seed: int) -> list[Leak]:
    rng = np.random.default_rng(seed)
    leaks = []
    for s in SPECS:
        for slot in range(2):  # at most two non-overlapping leaks per unit
            if rng.random() < 0.7:
                start = slot * 360 + rng.uniform(24, 200)
                rate = float(np.exp(rng.uniform(np.log(1.5), np.log(120))))
                leaks.append(Leak(s.code, start, start + rng.uniform(4, 120), rate, rng.uniform(0.5, 24)))
        if rng.random() < 0.3:
            start = rng.uniform(335, 375)
            leaks.append(Leak(s.code, start, start + rng.uniform(2, 6), rng.uniform(5, 25), is_leak=False))
    return leaks


def main():
    frames = [detect(dataset(pd.Timestamp("2025-01-01"), 30, random_leaks(s), s)).assign(run=s) for s in SEEDS]
    d = pd.concat(frames)
    ev = [event_metrics(f) for f in frames]
    tp, fp, fn = (sum(e[k] for e in ev) for k in ("tp", "fp", "fn"))
    p, r = tp / (tp + fp), tp / (tp + fn)
    result = {
        "datasets": len(SEEDS), "readings": len(d),
        "methods": {k: point_metrics(d, f) for k, f in
                    (("rules", "rule_flag"), ("isolation_forest", "if_flag"), ("combined", "is_anomaly"))},
        "events": {"precision": p, "recall": r, "f1": 2 * p * r / (p + r), "tp": tp, "fp": fp, "fn": fn},
    }
    (ROOT / "assets" / "holdout_metrics.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()

"""Scores the detector against metered releases of the demo week.

Run: python -m app.evaluate. The result is saved to assets/week_metrics.json.
"""
import json

import numpy as np

from . import dataset, detection as dt
from .db import ROOT


def evaluate() -> dict:
    d, rel = dataset.recording(), dataset.releases()
    s = dt.detect(dt.build(d, dataset.sensors(), dataset.units()))
    found, truth = dt.find_events(s), dt.truth_mask(s.table.index, rel)
    rows = []
    for r in rel.itertuples():
        hits = [f for f in found if f.start < r.end and f.end > r.start]
        best = max(hits, key=lambda f: f.mask.sum(), default=None)
        rows.append({"start": r.start.isoformat(), "unit": dataset.UNITS[r.code][0], "true_rate": r.rate_kg_h,
                     "found_unit": dataset.UNITS[best.unit][0] if best else None,
                     "estimated_rate": round(best.rate, 2) if best else None})
    ratios = np.array([x["estimated_rate"] / x["true_rate"] for x in rows if x["estimated_rate"]])
    return {
        "period": f"{d['time'].min().day} to {d['time'].max():%d %b %Y}", "sensors": int(d["sensor"].nunique()),
        "readings": len(d), "releases": len(rel),
        "methods": {k: dt.point_metrics(s.table[f], truth) for k, f in
                    (("rules", "rule_flag"), ("isolation_forest", "if_flag"), ("combined", "is_anomaly"))},
        "events": dt.event_metrics(found, rel), "items": rows,
        "right_unit": sum(x["unit"] == x["found_unit"] for x in rows),
        "median_ratio": round(float(np.median(ratios)), 2),
        "within_factor_3": int(((ratios > 1 / 3) & (ratios < 3)).sum()),
    }


if __name__ == "__main__":
    result = evaluate()
    (ROOT / "assets" / "week_metrics.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=1))

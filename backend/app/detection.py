"""Anomaly detection: threshold rules plus Isolation Forest."""
from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest

GAP_H = 3.0  # anomalies up to 3 h apart belong to one event
MIN_POINTS = 3  # isolated sensor spikes do not become events
LEVEL_Z = 6.0
JUMP_Z = 8.0
FEATURES = ["z_ppm", "z_roll", "z_jump", "z_press", "z_flow"]


def robust_baseline(values: np.ndarray) -> tuple[float, float]:
    """Median and σ with iterative clipping of high outliers, so a leak does not shift the baseline."""
    x = values
    for _ in range(8):
        med = np.median(x)
        sigma = max(1.4826 * np.median(np.abs(x - med)), 1e-6)
        kept = x[x <= med + 3.5 * sigma]
        if len(kept) == len(x):
            break
        x = kept
    return float(med), float(max(sigma, 0.03 * abs(med), 0.05))


def detect(df: pd.DataFrame) -> pd.DataFrame:
    """Input: code, recorded_at, readings. Adds features and flags, sorted by unit and time."""
    out = []
    for _, g in df.sort_values(["code", "recorded_at"]).groupby("code", sort=False):
        g = g.copy()
        base, sigma = robust_baseline(g["methane_concentration"].to_numpy())
        g["base"], g["sigma"] = base, sigma
        g["z_ppm"] = (g["methane_concentration"] - base) / sigma
        g["z_roll"] = g["z_ppm"].rolling(6, min_periods=1).median()
        g["z_jump"] = g["z_ppm"].diff(2).fillna(0)
        for src, dst in (("pressure", "z_press"), ("gas_flow", "z_flow")):
            med = g[src].median()
            mad = 1.4826 * (g[src] - med).abs().median()
            g[dst] = (g[src] - med) / max(mad, 0.002 * abs(med), 1e-6)
        out.append(g)
    d = pd.concat(out, ignore_index=True)

    d["r_level"] = d["z_ppm"] > LEVEL_Z
    d["r_jump"] = (d["z_jump"] > JUMP_Z) & (d["z_ppm"] > LEVEL_Z)
    d["r_press"] = (d["z_press"] < -2.5) & (d["z_ppm"] > 3)
    d["rule_flag"] = d["r_level"] | d["r_jump"] | d["r_press"]

    x = np.clip(d[FEATURES].to_numpy(), -50, 50)
    model = IsolationForest(n_estimators=100, max_samples=256, contamination="auto", random_state=42)
    d["if_flag"] = model.fit(x).score_samples(x) < -0.55
    # The forest reacts to anything unusual, so without a rule hit we also require elevated methane.
    d["is_anomaly"] = d["rule_flag"] | (d["if_flag"] & (d["z_ppm"] > 3) & (d["z_roll"] > 2))
    return d


@dataclass
class Segment:
    code: str
    start: pd.Timestamp
    end: pd.Timestamp
    rows: pd.DataFrame


def segments(d: pd.DataFrame, splits: dict[str, list] | None = None) -> list[Segment]:
    """Merges anomalous points into events. splits: repair completion times per unit."""
    result = []
    for code, g in d[d["is_anomaly"]].groupby("code", sort=False):
        t = g["recorded_at"]
        cut = t.diff() > pd.Timedelta(hours=GAP_H)
        for s in (splits or {}).get(code, []):
            cut |= (t > s) & (t.shift() <= s)
        for _, seg in g.groupby(cut.cumsum()):
            if len(seg) >= MIN_POINTS:
                result.append(Segment(code, seg["recorded_at"].iloc[0], seg["recorded_at"].iloc[-1], seg))
    return result


def confidence(rows: pd.DataFrame, duration_h: float) -> float:
    """Expert scale of agreement between methods, not a calibrated probability."""
    c = (0.35 + 0.25 * rows["rule_flag"].mean() + 0.20 * rows["if_flag"].mean()
         + 0.10 * min(1.0, rows["r_press"].mean() * 2) + 0.10 * min(1.0, duration_h / 12))
    return round(float(min(c, 0.97)), 2)


def explain(rows: pd.DataFrame, base: float) -> str:
    mean = rows["methane_concentration"].mean()
    reasons = [f"Average concentration is {mean:.0f} ppm, {mean / base:.1f} times the {base:.0f} ppm baseline"]
    if rows["r_level"].any():
        reasons.append(f"the {LEVEL_Z:.0f}σ threshold was exceeded in {rows['r_level'].mean():.0%} of readings")
    if rows["r_jump"].any():
        reasons.append("sharp rise within 1 hour")
    if rows["r_press"].mean() > 0.2:
        reasons.append("pressure dropped at the same time")
    if rows["if_flag"].any():
        reasons.append(f"Isolation Forest flagged {rows['if_flag'].mean():.0%} of readings")
    return "; ".join(reasons) + "."


def _prf(tp: int, fp: int, fn: int) -> dict:
    p = tp / (tp + fp) if tp + fp else 0.0
    r = tp / (tp + fn) if tp + fn else 0.0
    return {"precision": p, "recall": r, "f1": 2 * p * r / (p + r) if p + r else 0.0,
            "tp": tp, "fp": fp, "fn": fn}


def point_metrics(d: pd.DataFrame, flag: str) -> dict:
    y, p = d["true_rate"] > 0, d[flag].astype(bool)
    return _prf(int((y & p).sum()), int((~y & p).sum()), int((y & ~p).sum()))


def event_metrics(d: pd.DataFrame) -> dict:
    """An event counts as a hit if it overlaps a labelled leak in time."""
    truth = segments(d.assign(is_anomaly=d["true_rate"] > 0))
    found = segments(d)
    hit = lambda a, b: a.code == b.code and a.start <= b.end and b.start <= a.end
    tp = sum(any(hit(t, f) for f in found) for t in truth)
    fp = sum(not any(hit(t, f) for t in truth) for f in found)
    return _prf(tp, fp, len(truth) - tp)

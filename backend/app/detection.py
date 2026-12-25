"""Leak detection on a network of methane sensors: threshold rules, Isolation Forest, wind-based attribution."""
from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest

from .plume import response

STEP_H = 5 / 60
GAP_H = 1.0  # the wind can carry gas past every sensor for a while, so short gaps do not end an event
MIN_POINTS = 6  # half an hour of signal; isolated spikes do not become events
LEVEL_PPM = 0.5
JUMP_PPM = 1.0
VISIBLE = 0.05  # ppm per kg/h: below this the wind does not bring gas from the unit to any sensor
FEATURES = ["excess", "second", "roll", "jump", "wind_speed"]


@dataclass
class Signal:
    """Site-level series plus everything needed to attribute events."""
    table: pd.DataFrame  # index: time
    excess: np.ndarray  # (time, sensor), ppm above background
    response: np.ndarray  # (time, unit, sensor), ppm per kg/h
    units: list[str]


def build(readings: pd.DataFrame, sensors: pd.DataFrame, units: pd.DataFrame) -> Signal:
    """readings: time, sensor, methane, wind_speed, wind_direction."""
    ppm = readings.pivot_table(index="time", columns="sensor", values="methane").reindex(columns=sensors["name"])
    ppm = ppm.resample("5min").mean()
    # Each sensor has its own slowly drifting background: a low daily quantile.
    background = ppm.rolling(288, center=True, min_periods=36).quantile(0.25)
    excess = (ppm - background).clip(lower=0)

    w = readings.dropna(subset=["wind_speed", "wind_direction"])
    a = np.radians(w["wind_direction"])
    wind = pd.DataFrame({"time": w["time"], "u": -w["wind_speed"] * np.sin(a), "v": -w["wind_speed"] * np.cos(a)})
    wind = wind.groupby("time").median().reindex(ppm.index).interpolate(limit_direction="both").fillna(0)

    e = excess.fillna(0).to_numpy()
    ranked = np.sort(e, axis=1)
    t = pd.DataFrame({"excess": ranked[:, -1], "second": ranked[:, -2], "sensor": np.asarray(excess.columns)[e.argmax(axis=1)],
                      "readings": ppm.notna().sum(axis=1), "wind_speed": np.hypot(wind["u"], wind["v"])}, index=ppm.index)
    t["roll"] = t["excess"].rolling(6, min_periods=1).median()
    t["jump"] = t["excess"].diff(2).fillna(0)
    return Signal(t, e, response(units, sensors, wind["u"].to_numpy(), wind["v"].to_numpy()), list(units["code"]))


def detect(s: Signal) -> Signal:
    t = s.table
    t["r_level"] = t["excess"] > LEVEL_PPM
    t["r_jump"] = (t["jump"] > JUMP_PPM) & t["r_level"]
    t["rule_flag"] = t["r_level"]
    x = np.log1p(t[FEATURES].clip(lower=0).to_numpy())
    model = IsolationForest(n_estimators=100, max_samples=256, random_state=42).fit(x)
    t["if_flag"] = model.score_samples(x) < -0.5
    # The forest reacts to anything unusual, including wind, so elevated methane is still required.
    t["is_anomaly"] = t["rule_flag"] | (t["if_flag"] & (t["excess"] > LEVEL_PPM / 2))
    return s


@dataclass
class Segment:
    start: pd.Timestamp
    end: pd.Timestamp
    mask: np.ndarray  # steps between start and end
    unit: str = ""
    rate: float = 0.0
    fit: float = 0.0  # correlation between measured and modelled readings
    runner_up: float = 0.0


def segments(t: pd.DataFrame, splits: list | None = None) -> list[Segment]:
    """splits: repair completion times. Gas seen after a repair starts a new event."""
    hits = t.index[t["is_anomaly"].astype(bool)]
    if not len(hits):
        return []
    cut = np.diff(hits) > np.timedelta64(int(GAP_H * 60), "m")
    for s in splits or []:
        cut |= np.asarray((hits[:-1] <= s) & (hits[1:] > s))
    breaks = np.flatnonzero(cut) + 1
    return [Segment(h[0], h[-1], np.asarray((t.index >= h[0]) & (t.index <= h[-1])))
            for h in np.split(hits, breaks) if len(h) >= MIN_POINTS]


def attribute(s: Signal, seg: Segment) -> Segment:
    """Picks the unit whose modelled plume matches the sensors best and scales it to get the rate."""
    e = s.excess[seg.mask]
    fits, rates = [], []
    for i in range(len(s.units)):
        p = s.response[seg.mask, i]
        ok = p.std() > 0 and e.std() > 0
        fits.append(float(np.corrcoef(p.ravel(), e.ravel())[0, 1]) if ok else -1.0)
        rates.append(float((p * e).sum() / max((p * p).sum(), 1e-12)))
    order = np.argsort(fits)[::-1]
    seg.unit, seg.fit, seg.rate = s.units[order[0]], max(fits[order[0]], 0.0), rates[order[0]]
    seg.runner_up = max(fits[order[1]], 0.0) if len(order) > 1 else 0.0
    return seg


def find_events(s: Signal, splits: list | None = None) -> list[Segment]:
    return [attribute(s, g) for g in segments(s.table, splits)]


def visible(s: Signal, unit: str) -> np.ndarray:
    """Steps when the wind would carry gas from the unit to at least one sensor."""
    return s.response[:, s.units.index(unit)].max(axis=1) > VISIBLE


def confidence(rows: pd.DataFrame, seg: Segment) -> float:
    """Expert scale of agreement between methods, not a calibrated probability."""
    hours = len(rows) * STEP_H
    c = 0.25 + 0.2 * rows["rule_flag"].mean() + 0.15 * rows["if_flag"].mean() + 0.3 * seg.fit + 0.1 * min(1, hours / 4)
    return round(float(min(c, 0.97)), 2)


def explain(rows: pd.DataFrame, seg: Segment, unit_name: str) -> str:
    text = [f"Methane rose up to {rows['excess'].max():.1f} ppm above background, strongest at sensor "
            f"{rows.loc[rows['excess'].idxmax(), 'sensor']}",
            f"the {LEVEL_PPM} ppm limit was exceeded in {rows['r_level'].mean():.0%} of readings"]
    if rows["r_jump"].any():
        text.append("there was a sharp rise within 10 minutes")
    if rows["if_flag"].any():
        text.append(f"Isolation Forest flagged {rows['if_flag'].mean():.0%} of readings")
    sure = "clearly" if seg.fit - seg.runner_up > 0.15 else "slightly"
    return "; ".join(text) + f". Wind and sensor positions point to {unit_name}, which fits {sure} better than the other units."


def prf(tp: int, fp: int, fn: int) -> dict:
    p = tp / (tp + fp) if tp + fp else 0.0
    r = tp / (tp + fn) if tp + fn else 0.0
    return {"precision": p, "recall": r, "f1": 2 * p * r / (p + r) if p + r else 0.0, "tp": tp, "fp": fp, "fn": fn}


def truth_mask(index: pd.DatetimeIndex, releases: pd.DataFrame) -> np.ndarray:
    on = np.zeros(len(index), bool)
    for r in releases.itertuples():
        on |= np.asarray((index + pd.Timedelta(minutes=5) > r.start) & (index < r.end))
    return on


def point_metrics(flag, truth) -> dict:
    f, y = np.asarray(flag, bool), np.asarray(truth, bool)
    return prf(int((f & y).sum()), int((f & ~y).sum()), int((~f & y).sum()))


def event_metrics(found: list, releases: pd.DataFrame) -> dict:
    """An event is a hit if it overlaps a metered release in time."""
    hit = lambda f, r: f.start < r.end and f.end > r.start
    rel = list(releases.itertuples())
    tp = sum(any(hit(f, r) for f in found) for r in rel)
    return prf(tp, sum(not any(hit(f, r) for r in rel) for f in found), len(rel) - tp)

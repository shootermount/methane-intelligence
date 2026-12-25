"""Runs the unchanged detector on a campaign it was not tuned on: METEC, 1-8 March 2023.

Usage: python scripts/evaluate_holdout.py <raw folder> [folder with the "rdata" package]
Sensor coordinates are not published for 2023, so only detection is scored, not unit or rate.
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path += sys.argv[2:3]
import rdata  # noqa: E402

from app import detection as dt  # noqa: E402

raw = Path(sys.argv[1])
r = rdata.read_rda(raw / "ADED2023_forward_model_output_SAMPLE.RData")
t = np.asarray(r["times"])
time = pd.to_datetime(t, unit="s") if np.issubdtype(t.dtype, np.number) else pd.to_datetime(t)
time = pd.DatetimeIndex(time).tz_localize(None)
names = [str(c) for c in r["obs"].columns]
frames = [pd.DataFrame({"time": time, "sensor": n, "methane": pd.to_numeric(r["obs"].iloc[:, i]).to_numpy(),
                        "wind_speed": np.asarray(r["WS"], float), "wind_direction": np.degrees(np.asarray(r["WD"], float)) if np.nanmax(r["WD"]) < 7 else np.asarray(r["WD"], float)})
          for i, n in enumerate(names)]
d = pd.concat(frames).dropna(subset=["methane"])
a = np.radians(d["wind_direction"])
d["u"], d["v"] = -d["wind_speed"] * np.sin(a), -d["wind_speed"] * np.cos(a)
d = d.groupby(["sensor", pd.Grouper(key="time", freq="5min")])[["methane", "u", "v"]].mean().reset_index()
d["wind_speed"], d["wind_direction"] = np.hypot(d["u"], d["v"]), np.degrees(np.arctan2(-d["u"], -d["v"])) % 360

leaks = pd.read_csv(raw / "ADED2023_leak_data.csv")
for c in ("Start", "End"):
    leaks[c.lower()] = pd.to_datetime(leaks[f"tc_Exp{c}Datetime"], utc=True, format="mixed").dt.tz_localize(None)
# Simultaneous releases of one experiment count as one.
leaks = leaks[(leaks["end"] > time.min()) & (leaks["start"] < time.max())]
leaks = leaks.groupby(["start", "end"], as_index=False)["tc_C1MassFlow"].sum()

places = pd.DataFrame({"name": names, "lat": 40.0, "lon": -105.0, "height": 2.4})
unit = pd.DataFrame({"code": ["-"], "lat": [40.0], "lon": [-105.0], "height": [2.0]})
s = dt.detect(dt.build(d, places, unit))
y = dt.truth_mask(s.table.index, leaks)
found = dt.segments(s.table)
result = {"period": f"{time.min().day} to {time.max().day} {time.max():%b %Y}", "sensors": len(names), "readings": len(d), "releases": len(leaks),
          "methods": {k: dt.point_metrics(s.table[f], y) for k, f in
                      (("rules", "rule_flag"), ("isolation_forest", "if_flag"), ("combined", "is_anomaly"))},
          "events": dt.event_metrics(found, leaks)}
(ROOT / "assets/holdout_metrics.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
print(json.dumps(result, indent=1))
print("share of time with a release:", y.mean(), "events found:", len(found))
print(leaks.to_string())

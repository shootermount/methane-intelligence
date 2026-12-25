"""Builds the files in assets/data from the original public downloads.

Usage: python -I scripts/prepare_data.py <folder with raw files> <output folder>
Sources and licences are listed in DATA_SOURCES.md.
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

raw, out = Path(sys.argv[1]), Path(sys.argv[2])
CODES = {"Tank": "TK-1", "Separator.East": "SE-1", "Separator.West": "SW-1", "Wellhead.East": "WE-1", "Wellhead.West": "WW-1"}

sources = pd.read_csv(raw / "source_locations.csv", encoding="utf-8-sig")
sources.insert(0, "code", sources["name"].map(CODES))
sources.to_csv(out / "sources.csv", index=False)
pd.read_csv(raw / "sensor_locations.csv", encoding="utf-8-sig").to_csv(out / "sensors.csv", index=False)

# One-minute sensor readings are averaged to 5 minutes; wind is averaged as a vector.
d = pd.read_csv(raw / "ADED_data_clean_SAMPLE.csv", parse_dates=["time"])
a = np.radians(d["wind.direction"])
d["u"], d["v"] = -d["wind.speed"] * np.sin(a), -d["wind.speed"] * np.cos(a)
g = d.groupby(["name", pd.Grouper(key="time", freq="5min")])[["methane", "u", "v"]].mean().reset_index()
g = g.dropna(subset=["methane"])
g["wind_speed"] = np.hypot(g["u"], g["v"]).round(2)
g["wind_direction"] = (np.degrees(np.arctan2(-g["u"], -g["v"])) % 360).round(1)
g["methane"] = g["methane"].round(3)
g.rename(columns={"name": "sensor"})[["time", "sensor", "methane", "wind_speed", "wind_direction"]].sort_values(
    ["time", "sensor"]).to_csv(out / "metec_week.csv.gz", index=False)

# Metered releases: the ground truth.
r = pd.read_csv(raw / "leak_data.csv")
for c in ("Start", "End"):
    r[c.lower()] = pd.to_datetime(r[f"tc_Exp{c}Datetime"], utc=True, format="mixed").dt.tz_localize(None).dt.floor("s")
r = r[(r["end"] > d["time"].min()) & (r["start"] < d["time"].max())]
dist = (r["tc_Latitude"].to_numpy()[:, None] - sources["lat"].to_numpy()) ** 2 + (
    0.76 * (r["tc_Longitude"].to_numpy()[:, None] - sources["lon"].to_numpy())) ** 2
r["code"] = sources["code"].to_numpy()[dist.argmin(axis=1)]
r["rate_kg_h"] = (r["tc_C1MassFlow"] / 1000).round(3)
r[["start", "end", "code", "rate_kg_h"]].drop_duplicates().sort_values("start").to_csv(out / "releases.csv", index=False)

# Satellite plumes attributed to oil or gas.
s = pd.read_csv(raw / "sron.csv", dtype={"date": str})
s = s[s["estimated_source_type"].isin(["Oil", "Gas"])]
pd.DataFrame({"date": pd.to_datetime(s["date"]).dt.strftime("%Y-%m-%d"), "lat": s["lat"], "lon": s["lon"],
              "rate_t_h": s["source_rate_t/h"], "uncertainty_t_h": s["uncertainty_t/h"],
              "type": s["estimated_source_type"]}).to_csv(out / "satellite_plumes_2021.csv", index=False)

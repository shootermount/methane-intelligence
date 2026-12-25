"""Recorded data shipped with the app. See DATA_SOURCES.md for origin and licences."""
from functools import lru_cache

import pandas as pd

from .db import ROOT

DATA = ROOT / "assets" / "data"

SITE = {"name": "METEC test site, Colorado", "operator": "Colorado State University (METEC)", "lat": 40.59578, "lon": -105.13985}
# Names follow the source data. Hazard, criticality and repair cost are assumptions made for this demo.
UNITS = {
    "TK-1": ("Storage tanks", "Tank", 0.8, 0.8, 1500),
    "SE-1": ("East separator", "Separator", 0.7, 0.7, 1200),
    "SW-1": ("West separator", "Separator", 0.7, 0.7, 1200),
    "WE-1": ("East wellhead", "Wellhead", 0.6, 0.9, 2200),
    "WW-1": ("West wellhead", "Wellhead", 0.6, 0.9, 2200),
}
# The demo opens at this moment of the recording; the rest is replayed on request.
OPENS_AT = pd.Timestamp("2022-05-14 16:30")


@lru_cache
def units() -> pd.DataFrame:
    return pd.read_csv(DATA / "sources.csv")


@lru_cache
def sensors() -> pd.DataFrame:
    return pd.read_csv(DATA / "sensors.csv")


@lru_cache
def recording() -> pd.DataFrame:
    return pd.read_csv(DATA / "metec_week.csv.gz", parse_dates=["time"])


@lru_cache
def releases() -> pd.DataFrame:
    """Metered releases (ground truth). Used only to score the detector, never to detect."""
    return pd.read_csv(DATA / "releases.csv", parse_dates=["start", "end"])


@lru_cache
def satellite() -> pd.DataFrame:
    return pd.read_csv(DATA / "satellite_plumes_2021.csv")

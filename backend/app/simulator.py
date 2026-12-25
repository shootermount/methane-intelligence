"""Synthetic readings generator. No real facilities or measurements are used."""
from dataclasses import dataclass

import numpy as np
import pandas as pd

STEP_H = 0.5


@dataclass(frozen=True)
class Spec:
    code: str
    name: str
    type: str
    lat: float
    lon: float
    base_ppm: float
    k: float  # kg/h per 1 ppm
    pressure: float
    temperature: float
    flow: float
    hazard: float
    criticality: float
    repair_cost: float


FACILITY = {"name": "Severny demo site", "lat": 47.2140, "lon": 54.3180}
SPECS = [
    Spec("K-1", "Compressor station K-1", "Compressor", 47.2168, 54.3142, 12, 0.50, 62, 48, 5200, 1.0, 1.0, 7500),
    Spec("S-2", "Separator S-2", "Separator", 47.2151, 54.3215, 8, 0.45, 38, 35, 3100, 0.7, 0.7, 4200),
    Spec("T-3", "Pipeline section T-3", "Pipeline", 47.2112, 54.3260, 5, 0.60, 54, 22, 6400, 0.6, 0.8, 9000),
    Spec("R-4", "Tank farm R-4", "Tank", 47.2098, 54.3168, 15, 0.40, 6, 19, 900, 0.5, 0.4, 3000),
    Spec("F-5", "Flare line F-5", "Flare system", 47.2130, 54.3098, 20, 0.35, 9, 60, 700, 0.4, 0.3, 2500),
]
SPEC_BY_CODE = {s.code: s for s in SPECS}


@dataclass(frozen=True)
class Leak:
    code: str
    start_h: float
    end_h: float
    rate: float
    ramp_h: float = 1.0
    is_leak: bool = True  # False: routine gas release that looks like a leak


# Labelled events of the demo month, in hours from the start of the series.
DEMO_LEAKS = [
    Leak("K-1", 9 * 24, 10.2 * 24, 45),
    Leak("R-4", 12 * 24, 14 * 24, 20),
    Leak("F-5", 15 * 24, 15 * 24 + 5, 13, is_leak=False),
    Leak("S-2", 17 * 24, 18.5 * 24, 28),
    Leak("T-3", 20 * 24, 9999, 35, ramp_h=48),
    Leak("R-4", 23 * 24, 23 * 24 + 9, 8),
    Leak("F-5", 25 * 24, 9999, 14),
    Leak("K-1", 26.5 * 24, 9999, 140, ramp_h=3),
]


def generate(spec: Spec, times: pd.DatetimeIndex, hours: np.ndarray, leaks: list[Leak],
             rng: np.random.Generator, glitches: bool = True) -> pd.DataFrame:
    n = len(times)
    rate = np.zeros(n)
    label = np.zeros(n)
    for lk in leaks:
        if lk.code != spec.code:
            continue
        on = (hours >= lk.start_h) & (hours < lk.end_h)
        r = lk.rate * np.clip((hours - lk.start_h + STEP_H) / max(lk.ramp_h, STEP_H), 0, 1) * on
        rate += r
        if lk.is_leak:
            label += r
    # Slowly varying wind dispersion: the sensor does not see the exact rate.
    wind = np.zeros(n)
    for i in range(1, n):
        wind[i] = 0.95 * wind[i - 1] + rng.normal(0, 0.05)
    day = np.sin(2 * np.pi * (times.hour + times.minute / 60).to_numpy() / 24)
    ppm = spec.base_ppm * (1 + 0.10 * day + rng.normal(0, 0.06, n)) + rate / spec.k * np.exp(wind)
    if glitches:
        spikes = rng.random(n) < 0.002
        ppm = ppm + spikes * spec.base_ppm * rng.uniform(4, 12, n)
    return pd.DataFrame({
        "code": spec.code,
        "recorded_at": times,
        "methane_concentration": np.round(np.clip(ppm, 0.5, None), 2),
        "pressure": np.round(np.clip(
            spec.pressure * (1 + 0.004 * day + rng.normal(0, 0.006, n)) - rate * spec.pressure * 0.0006, 0.1, None), 2),
        "temperature": np.round(spec.temperature + 4 * day + rng.normal(0, 0.8, n), 1),
        "gas_flow": np.round(np.clip(spec.flow * (1 + rng.normal(0, 0.01, n)) - rate, 0, None), 1),
        "true_rate": np.round(label, 3),
    })


def dataset(start: pd.Timestamp, days: int, leaks: list[Leak], seed: int) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    times = pd.date_range(start, periods=int(days * 24 / STEP_H), freq="30min")
    hours = np.arange(len(times)) * STEP_H
    return pd.concat([generate(s, times, hours, leaks, rng) for s in SPECS], ignore_index=True)

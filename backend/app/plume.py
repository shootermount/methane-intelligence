"""Steady-state Gaussian plume: what each sensor should read if a given unit leaks 1 kg/h."""
import numpy as np

METHANE_KG_M3 = 0.657  # at about 25 °C, used only to convert kg/m³ to ppm


def to_metres(lat, lon, lat0: float, lon0: float) -> np.ndarray:
    lat, lon = np.asarray(lat, float), np.asarray(lon, float)
    return np.c_[(lon - lon0) * 111_320 * np.cos(np.radians(lat0)), (lat - lat0) * 110_540]


def response(units, sensors, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """ppm per kg/h, shaped (time, unit, sensor). units and sensors need lat, lon, height."""
    lat0, lon0 = float(np.mean(units["lat"])), float(np.mean(units["lon"]))
    src, sen = to_metres(units["lat"], units["lon"], lat0, lon0), to_metres(sensors["lat"], sensors["lon"], lat0, lon0)
    speed = np.maximum(np.hypot(u, v), 1e-3)
    ex, ey = (u / speed)[:, None], (v / speed)[:, None]
    wind = np.maximum(speed, 0.5)[:, None]
    zs = np.asarray(sensors["height"], float)
    out = np.zeros((len(u), len(src), len(sen)))
    for i, h in enumerate(np.asarray(units["height"], float)):
        dx, dy = (sen - src[i]).T
        along, across = dx * ex + dy * ey, -dx * ey + dy * ex
        d = np.maximum(along, 1)
        # Wide spreads: wind direction meanders inside each 5-minute average.
        sy, sz = 0.22 * d + 2, 0.14 * d + 1.5
        c = np.exp(-across**2 / (2 * sy**2)) * (
            np.exp(-(zs - h) ** 2 / (2 * sz**2)) + np.exp(-(zs + h) ** 2 / (2 * sz**2)))
        out[:, i] = (along > 0) * c / (2 * np.pi * wind * sy * sz) / 3600 / METHANE_KG_M3 * 1e6
    return out

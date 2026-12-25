"""Transparent 0–100 priority scoring model."""
from dataclasses import dataclass

WEIGHTS = {
    "volume": 20,
    "loss": 20,
    "hazard": 20,
    "duration": 10,
    "criticality": 10,
    "repeat": 10,
    "cheap_repair": 10,
}
LABELS = {
    "volume": "Leak volume",
    "loss": "Financial loss",
    "hazard": "Hazard",
    "duration": "Duration",
    "criticality": "Unit criticality",
    "repeat": "Recurrence",
    "cheap_repair": "Low repair cost",
}
# Values at which a factor gets full points (demo assumptions).
RATE_FULL = 5.0  # kg/h
LOSS_FULL = 1000.0  # $ over the forecast horizon
PEAK_FULL = 10.0  # ppm above background at the sensor
DURATION_FULL = 8.0  # h
REPEAT_FULL = 2  # previous events on the unit
COST_ZERO = 5000.0  # $, a repair this expensive gets no points


@dataclass(frozen=True)
class PriorityInput:
    rate_kg_h: float
    loss: float
    hazard: float
    peak_ppm: float
    duration_h: float
    criticality: float
    previous_events: int
    repair_cost: float


def _clamp(x: float) -> float:
    return max(0.0, min(1.0, x))


def level(score: float) -> str:
    if score >= 75:
        return "Critical"
    if score >= 50:
        return "High"
    if score >= 25:
        return "Medium"
    return "Low"


def score(p: PriorityInput) -> tuple[float, str, list[dict]]:
    """Returns the score, the level and each factor's contribution."""
    parts = {
        "volume": (p.rate_kg_h / RATE_FULL, f"{p.rate_kg_h:.1f} kg/h"),
        "loss": (p.loss / LOSS_FULL, f"${p.loss:,.0f} if not fixed"),
        "hazard": (
            0.5 * _clamp(p.hazard) + 0.5 * _clamp(p.peak_ppm / PEAK_FULL),
            f"class {p.hazard:.1f}, peak {p.peak_ppm:.1f} ppm",
        ),
        "duration": (p.duration_h / DURATION_FULL, f"{p.duration_h:.1f} h"),
        "criticality": (p.criticality, f"{p.criticality:.1f} of 1"),
        "repeat": (p.previous_events / REPEAT_FULL, f"previous events: {p.previous_events}"),
        "cheap_repair": (
            1 - p.repair_cost / COST_ZERO,
            f"repair ${p.repair_cost:,.0f}",
        ),
    }
    factors = [
        {
            "key": k,
            "label": LABELS[k],
            "max": WEIGHTS[k],
            "points": round(WEIGHTS[k] * _clamp(raw), 1),
            "input": text,
        }
        for k, (raw, text) in parts.items()
    ]
    total = round(sum(f["points"] for f in factors), 1)
    return total, level(total), factors

"""Rules for granting the Verified status."""
from dataclasses import dataclass

MIN_READINGS = 24
MIN_SPAN_H = 24.0
MIN_REDUCTION = 0.8  # the estimated rate must drop by at least 80%


@dataclass(frozen=True)
class Check:
    key: str
    label: str
    passed: bool
    detail: str


def evaluate(
    repaired: bool, readings_after: int, span_h: float, repeat_anomaly: bool, reduction: float | None
) -> tuple[bool, list[Check]]:
    enough = readings_after >= MIN_READINGS and span_h >= MIN_SPAN_H
    checks = [
        Check("repaired", "Repair completed", repaired, "yes" if repaired else "repair is still open"),
        Check(
            "readings",
            "Enough readings after repair",
            enough,
            f"{readings_after} useful readings (min {MIN_READINGS}) over {span_h:.0f} h (min {MIN_SPAN_H:.0f})",
        ),
        Check(
            "repeat",
            "No repeat anomaly",
            enough and not repeat_anomaly,
            "repeat anomaly detected"
            if repeat_anomaly
            else ("none detected" if enough else "not enough data yet"),
        ),
        Check(
            "reduction",
            f"Leak rate down by {MIN_REDUCTION:.0%} or more",
            enough and reduction is not None and reduction >= MIN_REDUCTION,
            "no data" if reduction is None else f"{'down' if reduction >= 0 else 'up'} {abs(reduction):.0%}",
        ),
    ]
    return all(c.passed for c in checks), checks

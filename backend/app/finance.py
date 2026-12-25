"""Loss estimate: kg/h × hours / (0.717 kg/m³ × methane fraction) × price per m³."""
from dataclasses import dataclass

METHANE_DENSITY = 0.717  # kg/m³ at 0 °C and 101.325 kPa


def gas_volume_m3(rate_kg_h: float, hours: float, methane_fraction: float) -> float:
    if not 0 < methane_fraction <= 1:
        raise ValueError("Methane fraction must be within (0, 1]")
    if rate_kg_h < 0 or hours < 0:
        raise ValueError("Rate and duration cannot be negative")
    return rate_kg_h * hours / (METHANE_DENSITY * methane_fraction)


@dataclass(frozen=True)
class LossEstimate:
    mass_kg: float
    volume_m3: float
    minimum: float
    base: float
    maximum: float


def estimate_loss(
    rate_kg_h: float, hours: float, methane_fraction: float, price_per_m3: float, uncertainty_factor: float
) -> LossEstimate:
    """uncertainty_factor: 3 means the true rate may be 3 times lower or higher."""
    if price_per_m3 < 0:
        raise ValueError("Price cannot be negative")
    if uncertainty_factor < 1:
        raise ValueError("Uncertainty factor cannot be below 1")
    volume = gas_volume_m3(rate_kg_h, hours, methane_fraction)
    base = volume * price_per_m3
    return LossEstimate(
        rate_kg_h * hours, volume, base / uncertainty_factor, base, base * uncertainty_factor
    )

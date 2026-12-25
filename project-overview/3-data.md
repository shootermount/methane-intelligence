# Data

## Sources

| Data | Amount | Source |
|---|---|---|
| Methane and wind readings, 9 to 15 May 2022 | 16,056 rows, 8 sensors | METEC test site, Colorado: [dataset](https://github.com/wsdaniels/DLQ), [paper](https://doi.org/10.1525/elementa.2023.00110) |
| Measured gas releases in the same week | 17 | Same dataset |
| Second campaign, 1 to 8 March 2023 | 20,002 rows, 10 sensors, 24 releases | METEC: [dataset](https://github.com/wsdaniels/CMS-durations), [paper](https://doi.org/10.1021/acs.estlett.4c00687) |
| Large methane plumes seen from space, 2021 | 1,332 | Sentinel-5P satellite: [dataset](https://zenodo.org/records/8087134), [paper](https://doi.org/10.5194/acp-23-9071-2023) |
| Gas price | $0.30 per m³ | US Henry Hub average for May 2022: [EIA](https://www.eia.gov/dnav/ng/hist/rngwhhdM.htm) |

Licences are listed in [DATA_SOURCES.md](../DATA_SOURCES.md).

## Why METEC

Accuracy can only be measured when the right answer is known. On a normal site nobody knows exactly when a leak started or how big it was. At METEC, gas is released on purpose and measured with a flow meter. So for every release we know the unit, the time and the rate.

The dataset also has wind, sensor positions and unit positions, which are needed to find the source. Its licence (MIT) allows reuse.

## Why two campaigns

The alert limits were chosen on the 2022 week. Measuring only on that week would make the result look too good. The 2023 campaign shows how the same settings work on new data.

## Why satellite data

It shows the scale of the problem worldwide. It is not used to detect leaks on the site: the satellite sees only plumes of many tonnes per hour, thousands of times larger, and cannot tell which unit leaks.

## Preparation

- Readings averaged from 1 to 5 minutes, which smooths out noise.
- Wind averaged as a vector, because the plain average of 350° and 10° gives the opposite direction.
- Only oil and gas plumes kept from the satellite data.

The script is [prepare_data.py](../backend/scripts/prepare_data.py).

## Real or not

| Real | Calculated by the app | Assumed for the demo |
|---|---|---|
| Methane, wind, positions | Alerts and their reasons | Repairs and their costs |
| Measured releases | Leaking unit and leak rate | Hazard and importance of units |
| Satellite plumes | Cost and priority | Methane share, 92% |
| Default gas price | Result of a repair | Rate uncertainty, 3 times |

**An important detail:** nobody repaired anything at METEC. A release simply ended on schedule. In the demo, this plays the role of a successful repair. The readings before and after are real, but the repair is not.

The detector never receives the measured releases. They are used only to score it and to show the "What really happened" note.

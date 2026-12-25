# Data sources

| Data | Source | Licence | What we changed |
|---|---|---|---|
| Methane and wind readings, sensor and unit positions, metered releases, 9 to 15 May 2022 | METEC test site (Colorado State University), published in [wsdaniels/DLQ](https://github.com/wsdaniels/DLQ). Paper: Daniels, Jia, Hammerling 2024, [doi:10.1525/elementa.2023.00110](https://doi.org/10.1525/elementa.2023.00110) | MIT, [copy](backend/assets/data/LICENSE-METEC-data.txt) | One-minute readings averaged to 5 minutes; readable unit names added |
| Second METEC campaign, 1 to 8 March 2023, used only to measure accuracy | [wsdaniels/CMS-durations](https://github.com/wsdaniels/CMS-durations). Paper: Daniels et al. 2024, [doi:10.1021/acs.estlett.4c00687](https://doi.org/10.1021/acs.estlett.4c00687) | MIT | Not included here, only the resulting metrics |
| Satellite methane plumes, 2021 | Schuit et al. 2023, Sentinel-5P/TROPOMI, [zenodo.org/records/8087134](https://zenodo.org/records/8087134). Paper: [doi:10.5194/acp-23-9071-2023](https://doi.org/10.5194/acp-23-9071-2023) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Only oil and gas plumes kept (1,332) |
| Default gas price, $0.30 per m³ | [EIA Henry Hub spot price](https://www.eia.gov/dnav/ng/hist/rngwhhdM.htm), May 2022: $8.14 per million BTU | US public domain | Converted to cubic metres and rounded |
| Map tiles | [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors | ODbL | None |

## Assumptions, not data

Repair history and costs, hazard and criticality ratings, the 92% methane share, and the factor of 3 for leak rate uncertainty were chosen for this demo.

`backend/scripts/prepare_data.py` rebuilds the data files from the original downloads. `backend/scripts/evaluate_holdout.py` repeats the 2023 accuracy test.

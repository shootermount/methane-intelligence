# Project description

Methane Intelligence helps oil and gas companies reduce losses from methane leaks. Sensors catch spikes in concentration, but they do not show how much gas is escaping, what to fix first, or whether a repair worked.

The platform connects these steps. Threshold rules and Isolation Forest find anomalies and explain why they were flagged. The system then estimates the loss as a range and scores priority from 0 to 100, showing what each factor contributes. Engineers manage the repair, and an event can be marked "Verified" only when new readings confirm the drop and the anomaly has not returned.

The working demo includes a map, analytics, CSV upload, and PDF and Excel reports. On separate synthetic data, event-level F1 is 87%. All readings are synthetic and amounts are estimates. Next step: a pilot on real data.

Stack: FastAPI, scikit-learn, React, SQLite.

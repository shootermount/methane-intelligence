# Project description

Methane Intelligence helps oil and gas companies cut losses from methane leaks. Sensors show that gas is in the air, but not which unit leaks, what it costs, what to fix first, or whether a repair worked.

The platform connects these steps. It detects leaks with threshold rules and Isolation Forest, uses wind to find the unit, estimates the loss as a range, and explains a 0–100 priority. An event can be marked "Verified" only when new readings confirm the drop.

The demo runs on real sensor records from the METEC test site in Colorado. On a second campaign it had not seen, it found 20 of 24 leaks with 4 false alarms (F1 83%). Repairs and costs are demo assumptions. Next step: a pilot on a working site.

Stack: FastAPI, scikit-learn, React, SQLite.

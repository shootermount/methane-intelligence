# Project overview

This folder explains what was built, with which tools, on which data, and how we know it works.

| File | Answers |
|---|---|
| [1-features.md](1-features.md) | What does the app do, and how does each part work? |
| [2-tech-stack.md](2-tech-stack.md) | Which technologies are used, and why these? |
| [3-data.md](3-data.md) | Where does the data come from? What is real and what is assumed? |
| [4-metrics.md](4-metrics.md) | How accurate is it, and why do we measure it this way? |
| [5-tests.md](5-tests.md) | What is tested, and what is not? |

**In short:** the app reads methane sensors, finds leaks, points to the leaking unit, estimates the cost, ranks repairs, and uses new readings to check that a repair worked. It runs on real records from a gas test site in Colorado. On a test campaign it had not seen before, it found 20 of 24 leaks with 4 false alarms.

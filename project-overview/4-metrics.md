# Metrics

## Results

**Finding leaks**

| Data | Leaks | Found | False alarms | Precision | Recall | F1 |
|---|---|---|---|---|---|---|
| **New data, March 2023** | 24 | 20 | 4 | 83% | 83% | **83%** |
| Demo week, May 2022 | 17 | 17 | 2 | 89% | 100% | 94% |

The first row is the honest one. Alert limits were chosen on the demo week, so its result is too optimistic.

**Finding the unit and the rate (demo week)**

| Question | Result |
|---|---|
| Was the right unit named? | 15 of 17 |
| Was the leak rate within 3 times of the real one? | 15 of 17 |
| Largest error | about 7 times too high |

This was not measured for 2023, because sensor positions were not published for that campaign.

## What the metrics mean

- **Precision:** how many alerts were real. Low precision sends crews out for nothing.
- **Recall:** how many real leaks were found. Low recall means gas keeps leaking unnoticed.
- **F1:** one number that is high only when both are high.

A leak counts as found if an alert overlaps it in time. An alert that overlaps no leak is false. Precision is calculated as found leaks ÷ (found leaks + false alarms).

## Why these

- **Why not accuracy?** It gives one number and hides the type of mistake. A missed leak and a needless visit have different costs.
- **Why count whole leaks?** An engineer works with leaks, not with 5-minute readings.
- **Why "within 3 times"?** The wind changes all the time and the sensors are few, so an exact rate is out of reach. This limit matches the cost range in the app.

## Comparing the methods

Here every 5-minute step counts separately. This is stricter, because at some moments the wind carries gas away from all sensors.

| Method | F1, new data | F1, demo week |
|---|---|---|
| Threshold rules | 74% | 78% |
| Isolation Forest | 62% | 43% |
| Both together (used) | 74% | 78% |

Isolation Forest adds almost nothing to the result. On new data it is careful: 91% precision but only 47% recall. We keep it because its agreement with the rules feeds the confidence value of an alert. We do not claim that machine learning does the main work.

## Limits

- Both campaigns come from one test site. Accuracy on a working site is unknown.
- 41 leaks in total is a small number, so a few leaks more or less would change the percentages noticeably.
- Leaks at the test site were planned. Real sites have venting and several leaks at once.

## Repeat the measurement

```bash
cd backend
python -m app.evaluate          # demo week
```

The 2023 result needs the original files from the [dataset](https://github.com/wsdaniels/CMS-durations) and the `rdata` package; see [evaluate_holdout.py](../backend/scripts/evaluate_holdout.py).

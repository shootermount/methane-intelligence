# What was built

The app follows one path: **find a leak → estimate the cost → plan the repair → check the result → report**.

## 1. Finding leaks

1. Readings from 8 sensors are averaged over 5 minutes.
2. Each sensor gets its own background level, because clean air also contains methane and sensors drift. The background is the lower quarter of readings within a 24-hour window.
3. A reading more than 0.5 ppm above background is suspicious. Isolation Forest, a machine learning method, also marks unusual combinations of methane, change over time and wind.
4. At least 6 suspicious steps (30 minutes) become one alert. Gaps of up to 1 hour are joined, since wind can briefly blow gas past all sensors.

Every alert says in words why it was raised.

## 2. Finding the unit and the leak rate

For each unit, the app calculates what every sensor would read if that unit were leaking, given the wind (a Gaussian plume model). The unit that matches the real readings best is named as the source. Scaling its plume to the readings gives the leak rate in kg/h.

## 3. Cost

```
gas volume (m³) = kg/h × hours ÷ (0.717 × methane share)
cost            = gas volume × price per m³
```

0.717 kg/m³ is the density of methane at 0 °C and normal pressure. The leak rate is uncertain, so the cost is always a range: 3 times lower to 3 times higher. The app shows the loss so far and the loss over 30 days without a repair.

## 4. Priority from 0 to 100

| Factor | Points | Full points at |
|---|---|---|
| Leak rate | 20 | 5 kg/h |
| Cost if not fixed | 20 | $1,000 in 30 days |
| Hazard | 20 | highest hazard class and 10 ppm above background |
| Duration | 10 | 8 hours |
| Importance of the unit | 10 | highest rating |
| Repeat leaks | 10 | 2 earlier alerts |
| Cheap repair | 10 | $0 (no points from $5,000) |

Critical starts at 75, High at 50, Medium at 25. This is a plain formula and not a trained model, because an engineer must be able to see why one leak comes first. The weights are our choice, not an industry standard.

## 5. Repair and check

Statuses: Detected → Under review → Confirmed → Repair scheduled → Repair in progress → Repaired → Verified. An alert can also be closed as a false alarm.

**Verified** is allowed only when all of these are true:

- the repair is finished;
- at least 24 useful readings cover at least 24 hours after it;
- the unit has not leaked again;
- the leak rate fell by 80% or more.

A reading is useful if the wind was blowing from the unit towards a sensor and no other unit was leaking. Otherwise, silence proves nothing.

## 6. Pages

| Page | What it is for |
|---|---|
| Overview | Active leak, what to fix first, main numbers |
| Map | Units and sensors of the site; large leaks seen by satellite |
| Alerts | Full list with filters by unit, status, priority, date and source |
| Alert page | Next step, sensor chart, reason, cost, priority, task, history |
| Repairs | Open and finished tasks |
| Analytics | Losses by unit and day, repair results |
| Reports | PDF and Excel for chosen days |
| Data and accuracy | Sources, metrics, CSV upload |
| Settings | Gas price, methane share, uncertainty, forecast length |

Two roles: **engineers** handle alerts, repairs and uploads; **managers** change settings. The server checks permissions, not only the interface.

## Not built

Real user accounts, several sites, file attachments, manual leak entry, live sensor connections. The app has no buttons that pretend otherwise.

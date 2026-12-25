# Three-minute demo script

**Before you start:** open the link a few minutes early, enter as an engineer and click "Reset demo". The figures below match the original data.

| Time | Action | What to say |
|---|---|---|
| 0:00 | Sign-in screen | "A sensor shows that methane has gone up. But what does it cost, what should we fix first, and did the repair work? We answer all three. The data is synthetic and the amounts are estimates." |
| 0:20 | **Enter the demo** | "The system found eight events in a month. Right now about 195 kilograms of methane escape every hour. That is roughly two thousand dollars a day at an assumed gas price." |
| 0:40 | **Open map** | "Five units. The most urgent is compressor station K-1, with critical priority." |
| 0:55 | **Open event** | "Here is why it was flagged: concentration is over 25 times the baseline and pressure dropped. The loss is a range with an open formula. Priority is 90 out of 100, and you can see what each factor adds." |
| 1:25 | **Start review** → **Confirm leak** → **Create task** → **Start repair** → **Complete repair** | "An engineer confirms the leak, not the algorithm. Then come the task, assignee, due date and estimate." |
| 1:50 | "Before and after repair" panel; **Verify result** is disabled | "You cannot close an event on someone's word. It takes a full day of readings and no repeat anomaly." |
| 2:05 | **Repair succeeded** → **Verify result** | "The simulator added 48 hours of readings. Methane is back to baseline, so the result can be verified." |
| 2:25 | **Go to report** → **Download PDF** | "Managers get a report with events, losses and repair results." |
| 2:40 | **Data and model** | "On separate synthetic data, event-level F1 is 87%. False positives come from routine gas releases, and we show that openly. The next step is a pilot on real readings." |

**If asked what happens after a bad repair:** reset the demo, repeat the steps and click **Leak remains**. The system refuses to verify the repair and opens a new event linked to the previous one.

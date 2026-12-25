# Tests

## Backend: 28 tests, all pass

We tested the places where a mistake would cost the most: money, priority, and closing a leak that is still active.

| What is tested | Why |
|---|---|
| Loss formula against a hand-calculated example, zero values, invalid input | A wrong formula makes every cost wrong |
| Priority: weights add up to 100, a hand-calculated score, exact level borders (74.9 and 75) | The order of repairs depends on it |
| "Verified": 8 cases, such as 23 readings instead of 24, or a drop of 79% instead of 80% | A leak must not be closed too early |
| Detector on the recorded week gives the published metrics | Numbers in the docs must match the code |
| Gas seen after a repair starts a new alert | A failed repair must stay visible |
| Measured releases are not part of the detector's input | Otherwise the metrics would be meaningless |
| Full path of a successful repair | The main scenario |
| A repeat leak blocks verification | The main protection from a false "fixed" |
| Roles and invalid input | A manager cannot change statuses, an engineer cannot change the price |
| CSV: valid file, duplicates, broken rows, wrong columns | Users upload imperfect files |
| PDF and Excel; text such as `=1+1` stays text | A formula typed by a user must not run in Excel |
| An old database is rebuilt on start | An update must not break the launch |

```bash
cd backend
python -m pytest -q
```

## Browser test

[e2e/scenario.mjs](../e2e/scenario.mjs) opens the site in Chrome and works like a user: goes from an active leak to a verified repair, downloads both reports, uploads a CSV, changes the price and resets the demo. It then opens the pages at phone width (375 px).

On the way it checks for:

- errors in the browser console;
- pages wider than the phone screen;
- accessibility problems (axe, WCAG 2.2 A and AA rules);
- text left in Russian. The browser runs with Russian settings, because the first version mixed two languages.

The last run found no problems, both locally and in Docker.

```bash
cd e2e
npm ci
node scenario.mjs http://localhost:8000
```

Google Chrome and a running app are required. The test resets the demo data.

## Not tested

- Many users at the same time.
- Hosting on Render: the settings file is ready, but the app has not been deployed there.
- Work with a real screen reader. Automatic checks find only part of the problems.

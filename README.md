# Methane Intelligence

A working demo that finds methane leaks in sensor data, estimates what they cost, ranks repairs, and checks that each repair actually worked.

**[Watch the demo video (2:50)](https://drive.google.com/file/d/1AL_6-XeVETNltEx1h-mNz2lqAjHnKQUg/view?usp=sharing)**

**You can view our project presentation [here]((https://drive.google.com/file/d/1NZEx7Wacplpjz8qMGax4O2y1SrDGSOJM/view?usp=sharing)).**

## Try it

You need [Docker](https://docs.docker.com/get-started/get-docker/). No keys, accounts or downloads of data are required.

```bash
docker build -t methane-intelligence "https://github.com/shootermount/methane-intelligence.git#main"
docker run --rm -p 8000:8000 methane-intelligence
```

Open http://localhost:8000 and click **Open the demo**. For a guided tour, follow the [three-minute script](docs/DEMO.md). To run without Docker, see [Run it](#run-it).

![Overview: active leak, site drawing and repair list](docs/images/overview.png)

> **The sensor readings are real.** They were recorded in May 2022 at METEC, a test site in Colorado where gas is released on purpose and measured, so the right answers are known. Repairs, costs and money amounts are demo assumptions. The project has no customers or deployments yet.

**More detail:** [features](project-overview/1-features.md) · [tech stack](project-overview/2-tech-stack.md) · [data](project-overview/3-data.md) · [metrics](project-overview/4-metrics.md) · [tests](project-overview/5-tests.md)

## The problem

Leak data is scattered across sensors, inspection rounds and repair logs. It is hard to see quickly which leak costs the most, what to fix first, and whether a repair helped.

## The solution

One connected workflow: **overview → map → alert → loss and priority → repair task → statuses → before and after → report**.

| Step | How it works |
|---|---|
| Detection | Threshold rules plus Isolation Forest on 8 sensors. Every alert has a reason and a confidence level |
| Source and rate | A simple plume model uses the wind and sensor positions to pick the leaking unit and estimate kg/h |
| Loss | `kg/h × hours / (0.717 kg/m³ × methane fraction) × price per m³`, shown as minimum, base and maximum |
| Priority | 0–100: volume 20, loss 20, hazard 20, duration 10, criticality 10, recurrence 10, low repair cost 10 |
| Repair | Task, assignee, due date, estimate, comments and status history |
| Verification | "Verified" requires 24+ useful readings over 24+ hours after the repair, no repeat leak at the unit, and an 80%+ drop in the leak rate |
| Reports | PDF and Excel for any period |

![Event page: evidence, cost, priority and progress](docs/images/event.png)

There are two demo roles. **Engineers** handle events, repairs and CSV uploads. **Managers** set the gas price and calculation parameters. Both can view everything, and the server enforces permissions.

## How the demo works in time

The demo opens on 14 May 2022 at 16:25 UTC, during a real 6.11 kg/h release from the storage tanks. **Show the next 24 hours** adds the next part of the recording. So the readings after a repair are real too: the tank release did stop, and another release at the west separator did come back. Nothing is simulated.

## Data

- **Real:** methane and wind readings (16,056 rows), positions of 8 sensors and 5 units, 17 metered releases, 1,332 satellite plumes, and the default gas price.
- **Calculated by the app:** alerts, leaking unit, leak rate, losses and priorities.
- **Assumed:** repair history and costs, hazard and criticality ratings, methane share.
- **Your own readings** can be uploaded as CSV on the "Data and accuracy" page, where a sample file is available.

Links, licences and changes are listed in [DATA_SOURCES.md](DATA_SOURCES.md).

## Accuracy

| | Precision | Recall | F1 |
|---|---|---|---|
| **Unseen data**, March 2023: 24 leaks | 83% | 83% | 83% |
| Demo week, May 2022: 17 leaks | 89% | 100% | 94% |

Trust the first row more: alert limits were chosen on the demo week, while the 2023 test ran with nothing changed. A leak counts as found if an alert overlaps it in time.

By 5-minute step on the unseen data, F1 is 74% for rules, 62% for Isolation Forest and 74% for both together. The rules do most of the work.

In the demo week the system picked the right unit in 15 of 17 leaks. The estimated rate was within 3 times of the metered one in 15 of 17, with errors of up to about 7 times. That is why every cost is shown as a range.

To reproduce the demo week result, run `python -m app.evaluate` in `backend`.

## Accessibility

- Dark text on a light background, at least 6:1 contrast for text, 16 px base size and large buttons.
- Works with a keyboard and has a skip link, visible focus and form errors tied to fields.
- Priority and status are never shown by colour alone. Charts have text descriptions.
- Animation stops when the system asks for reduced motion.
- Automated axe checks (WCAG 2.2 A and AA) found no violations on any page, on desktop and on a 375 px phone screen. No manual test with a screen reader has been done.

## Architecture

```
React + TypeScript + Vite + Tailwind CSS + Recharts + Leaflet
        │  REST /api
FastAPI ── services.py      events, statuses, tasks, before/after comparison
        ├─ detection.py     rules, Isolation Forest, source and rate
        ├─ finance.py       loss formula
        ├─ priority.py      scoring model
        ├─ verification.py  conditions for "Verified"
        ├─ plume.py         wind and plume model
        ├─ dataset.py       recorded data
        └─ reports.py       PDF and Excel
        │  SQLAlchemy
SQLite
```

FastAPI serves both the API and the built frontend, so the app is one container and one service. API docs are at `/docs`.

## Run it

### Docker

```bash
docker build -t methane-intelligence .
docker run --rm -p 8000:8000 methane-intelligence
```

Open http://localhost:8000.

### Without Docker (Windows, PowerShell)

Requires Python 3.11 and Node.js 24.

```powershell
py -3.11 -m venv .venv
.venv\Scripts\python -m pip install -r backend\requirements-dev.txt
cd frontend; npm ci; npm run build; cd ..\backend
..\.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

The database `backend/data/methane.db` is created and filled on first start. For frontend development, also run `npm run dev` in `frontend`.

scikit-learn is pinned to 1.7.2 because Windows Smart App Control blocked a library file from 1.9.1 on the development machine.

### Tests

```powershell
cd backend
..\.venv\Scripts\python -m pytest -q
```

The browser test is described in [5-tests.md](project-overview/5-tests.md).

### Environment variables

| Name | Purpose |
|---|---|
| `PORT` | Container port, 8000 by default |
| `SECRET_KEY` | Signs demo tokens. If unset, a new key is generated on every start |
| `DB_PATH` | Path to the SQLite file |

## Deploy to Render

1. Sign in at https://dashboard.render.com with GitHub.
2. Choose **New → Blueprint** and select this repository. Render reads `render.yaml`.
3. Confirm and wait for the **Live** status.
4. Copy the public `https://….onrender.com` link from the service page.
5. Open it in a private window and walk through [docs/DEMO.md](docs/DEMO.md).

Free services sleep when idle and take a while to wake up, so open the link a few minutes before presenting. Their disk is temporary: a restart restores the original demo data. Any other Docker host that passes a `PORT` variable will also work.

## Limitations

- All visitors to a public link share one database. "Start over" restores the original data for everyone.
- Passwordless sign-in is for the demo only and is not real authentication.
- METEC releases are deliberate tests of 0.5 to 6 kg/h. A working site has several leaks at once, venting and other sources, so accuracy must be measured again there.
- The plume model is simple and assumes one leaking unit at a time.
- The density of 0.717 kg/m³ applies at 0 °C and 101.325 kPa.
- Confidence shows how well the methods agree. It is not the probability of a leak.
- The recording ends on 15 May 2022 at 23:55 UTC.

**Not in this version:** manual leak entry, an administrator role, site and user management, task attachments, and adjustable priority weights. The interface has no placeholder buttons for them.

## Roadmap

1. PostgreSQL and PostGIS instead of SQLite.
2. A pilot on a working site, with accuracy measured again.
3. Several leaks at once and better leak rate estimates.
4. Planned gas releases taken into account to reduce false alarms.
5. Real authentication, multiple sites, attachments and manual entry.

## Authors

- [shootermount](https://github.com/shootermount)
- [loveyourz-s](https://github.com/loveyourz-s)
- [Aru537](https://github.com/Aru537)

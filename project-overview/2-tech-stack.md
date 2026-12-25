# Tech stack

## Backend

| Technology | Used for | Why |
|---|---|---|
| Python 3.11 | All server code | Data processing, machine learning and the API in one language |
| FastAPI, Uvicorn | API and serving the website | Checks input automatically and generates API docs at `/docs` |
| SQLAlchemy, SQLite | Storing readings, alerts, tasks and history | No separate database server is needed for a demo. SQLAlchemy makes a later move to PostgreSQL easier |
| pandas, NumPy | Averaging, background level, plume model | Fast calculations on whole tables |
| scikit-learn | Isolation Forest | Ready implementation; needs no labelled examples to train |
| ReportLab, openpyxl | PDF and Excel reports | Create files directly, without an office program |
| pytest | Tests | Short, readable tests |

## Frontend

| Technology | Used for | Why |
|---|---|---|
| React, TypeScript | Interface | Reusable parts; types catch mistakes before launch |
| Vite | Build | Builds the site in under a second |
| Tailwind CSS | Styling | Colours and sizes are set in one place |
| Recharts | Charts | Works as React components |
| Leaflet, OpenStreetMap | Maps | Free and need no API key |

## Launch

Docker packs everything into one container: FastAPI serves both the API and the website. `render.yaml` holds the settings for hosting on Render. In a check with 512 MB of memory and half a CPU core, the container was ready in 9 seconds and used about 210 MB.

## Why Isolation Forest and not a neural network

The dataset has only 17 leaks in one week. A neural network would memorise them. Isolation Forest looks for unusual readings and needs no labels. Even so, simple rules do most of the work here, as [the metrics](4-metrics.md) show.

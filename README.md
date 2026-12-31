# PARKnSHOP indent planner

Forecast first from the 2025 workbook, then plan DC indent with planner review.

## Layout

- `frontend/` planner UI
- `backend/` FastAPI, forecast pipeline, planning engine, LLM, and database
- `data/` local database and processed files
- `docs/` flow notes and reference screens
- `notebooks/` analysis notebooks

## Setup

```
uv sync
```

Client workbooks, `data/`, `runs/`, `models/`, and SQLite files stay off Git.

## Forecast pipeline

Run these from the repo root:

```
uv run python -m backend.pipeline.run --stage all --run-id demo
uv run python -m backend.pipeline.run --stage train --run-id demo --horizons 1-19
uv run python -m backend.pipeline.run --stage forecast --run-id demo --item BAAGHI
uv run python -m backend.pipeline.run --stage accuracy --run-id demo
```

## App

```
$env:PYTHONPATH="backend"
uv run python -m db.import_data
uv run python -m db.simulate
uv run python -m db.plan_run
uv run uvicorn api.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000

Optional frontend-only server, with the API still on port 8000:

```
uv run python frontend/serve.py
```

Open http://127.0.0.1:5173

Backend start logs the bind address, data path, and frontend path. Frontend start logs the UI URL and API target.

Planning stock, Open PO, and GIT are simulated until real files are loaded. Forecast Analysis uses real forecast vs sales only.

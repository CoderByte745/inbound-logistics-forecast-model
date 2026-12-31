# PARKnSHOP indent planner

Forecast first from the 2025 workbook, then plan DC indent with planner review.

## Setup

```
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Client workbooks, `data/`, `runs/`, `models/`, and SQLite files stay off Git.

## Forecast pipeline

```
.\.venv\Scripts\python.exe -m pipeline.run --stage all --run-id demo
.\.venv\Scripts\python.exe -m pipeline.run --stage train --run-id demo --horizons 1-19
.\.venv\Scripts\python.exe -m pipeline.run --stage forecast --run-id demo --item BAAGHI
.\.venv\Scripts\python.exe -m pipeline.run --stage accuracy --run-id demo
```

## App

```
.\.venv\Scripts\python.exe -m db.import_data
.\.venv\Scripts\python.exe -m db.simulate
.\.venv\Scripts\python.exe -m db.plan_run
.\.venv\Scripts\python.exe -m uvicorn api.main:app --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000

Planning stock, Open PO, and GIT are simulated until real files are loaded. Forecast Analysis uses real forecast vs sales only.

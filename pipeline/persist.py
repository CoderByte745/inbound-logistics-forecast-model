from __future__ import annotations

import json
from pathlib import Path

import polars as pl

from pipeline.paths import PROCESSED, ensure_dirs, run_dir


def write_csv(df: pl.DataFrame, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    df.write_csv(path)


def persist_run(run_id: str, name: str, df: pl.DataFrame) -> Path:
    ensure_dirs()
    run_path = run_dir(run_id) / "outputs" / f"{name}.csv"
    write_csv(df, run_path)
    write_csv(df, PROCESSED / f"{name}.csv")
    return run_path


def persist_json(run_id: str, name: str, payload: dict) -> Path:
    ensure_dirs()
    path = run_dir(run_id) / "outputs" / f"{name}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, indent=2)
    path.write_text(text, encoding="utf-8")
    (PROCESSED / f"{name}.json").write_text(text, encoding="utf-8")
    return path

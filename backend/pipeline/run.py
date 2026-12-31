from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from applog import setup_logging
from pipeline.accuracy import high_error_weeks, item_accuracy, overall_scores
from pipeline.features import build_panel, origin_features
from pipeline.forecast import forecast_future
from pipeline.load import load_workbook
from pipeline.paths import ensure_dirs, run_dir
from pipeline.persist import persist_json, persist_run
from pipeline.train import backtest, parse_horizons, train_final
from pipeline.week_states import classify_week_states

logger = setup_logging("parknshop.pipeline")


def prepare(run_id: str):
    books = load_workbook()
    weekly, items = classify_week_states(books["sales"])
    persist_run(run_id, "week_states", weekly)
    persist_run(run_id, "item_flags", items)
    persist_run(run_id, "item_master", books["master"])
    persist_run(run_id, "sales_weekly", books["sales"])
    persist_run(run_id, "moq_sample", books["moq"])
    panel = build_panel(weekly, books["master"])
    feats = origin_features(panel)
    return books, weekly, items, panel, feats


def stage_prepare(run_id: str) -> None:
    prepare(run_id)
    print(f"prepared run {run_id}")


def stage_train(run_id: str, horizons: list[int], rounds: int, train_week: str) -> None:
    _, _, _, panel, feats = prepare(run_id)
    summary, preds = backtest(panel, feats, horizons, rounds)
    persist_run(run_id, "horizon_accuracy", summary)
    persist_run(run_id, "backtest_preds", preds)
    persist_json(run_id, "overall_accuracy", overall_scores(preds))
    train_final(panel, feats, horizons, rounds, train_week)
    print(f"trained run {run_id}")


def stage_forecast(run_id: str, horizons: list[int], item: str | None) -> None:
    _, _, _, panel, feats = prepare(run_id)
    forecast = forecast_future(panel, feats, horizons, item=item)
    persist_run(run_id, "item_forecast", forecast)
    print(f"forecast rows: {forecast.height}")


def stage_accuracy(run_id: str) -> None:
    from pipeline.paths import PROCESSED
    import polars as pl

    preds_path = run_dir(run_id) / "outputs" / "backtest_preds.csv"
    if not preds_path.exists():
        preds_path = PROCESSED / "backtest_preds.csv"
    preds = pl.read_csv(preds_path)
    acc = item_accuracy(preds)
    persist_run(run_id, "item_accuracy", acc)
    persist_run(run_id, "high_error_items", acc.head(100))
    persist_run(run_id, "high_error_weeks", high_error_weeks(preds))
    persist_json(run_id, "overall_accuracy", overall_scores(preds))
    print(overall_scores(preds))


def run(stage: str, run_id: str, horizons: list[int], rounds: int, train_week: str, item: str | None) -> None:
    logger.info("Pipeline starting stage=%s run_id=%s horizons=%s", stage, run_id, horizons)
    ensure_dirs()
    meta = {
        "run_id": run_id,
        "stage": stage,
        "horizons": horizons,
        "started_at": datetime.now(timezone.utc).isoformat(),
    }
    persist_json(run_id, "run_meta", meta)
    if stage in {"prepare", "all"}:
        stage_prepare(run_id)
    if stage in {"train", "all"}:
        stage_train(run_id, horizons, rounds, train_week)
    if stage in {"forecast", "all"}:
        stage_forecast(run_id, horizons, item)
    if stage in {"accuracy", "all"}:
        stage_accuracy(run_id)
    meta["finished_at"] = datetime.now(timezone.utc).isoformat()
    persist_json(run_id, "run_meta", meta)
    logger.info("Pipeline finished stage=%s run_id=%s", stage, run_id)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="PARKnSHOP forecast pipeline")
    parser.add_argument("--stage", required=True, choices=["prepare", "train", "forecast", "accuracy", "all"])
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--horizons", default="1-19")
    parser.add_argument("--item", default=None)
    parser.add_argument("--num-rounds", type=int, default=80)
    parser.add_argument("--train-week", default="2025w52")
    args = parser.parse_args(argv)
    run(args.stage, args.run_id, parse_horizons(args.horizons), args.num_rounds, args.train_week, args.item)


if __name__ == "__main__":
    main()

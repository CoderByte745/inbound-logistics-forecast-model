from __future__ import annotations

import json
from pathlib import Path

import lightgbm as lgb
import numpy as np
import polars as pl

from pipeline.features import CAT_COLS, FEATURES, N_WEEKS, build_rows
from pipeline.metrics import bias, wape
from pipeline.paths import MODELS

PARAMS = dict(
    objective="tweedie",
    tweedie_variance_power=1.2,
    learning_rate=0.05,
    num_leaves=31,
    min_data_in_leaf=40,
    feature_fraction=0.8,
    bagging_fraction=0.8,
    bagging_freq=1,
    lambda_l2=1.0,
    verbose=-1,
    seed=42,
)
TEST_START = 41
TEST_STEP = 4
MIN_TRAIN_WEEKS = 8
CAT_IDX = [FEATURES.index(c) for c in CAT_COLS]


def parse_horizons(text: str) -> list[int]:
    if "-" in text:
        a, b = text.split("-", 1)
        return list(range(int(a), int(b) + 1))
    return [int(x) for x in text.split(",") if x.strip()]


def _train(X, y, rounds: int):
    dataset = lgb.Dataset(X, y, feature_name=FEATURES, categorical_feature=CAT_IDX, free_raw_data=False)
    return lgb.train(PARAMS, dataset, num_boost_round=rounds)


def backtest(panel, feats, horizons: list[int], rounds: int) -> tuple[pl.DataFrame, pl.DataFrame]:
    fold_starts = list(range(TEST_START, N_WEEKS + 1, TEST_STEP))
    pred_rows = []
    summary = []
    items = panel["items"]
    for horizon in horizons:
        built = build_rows(panel, feats, horizon)
        if built is None:
            continue
        X, y, info = built
        item_idx, origin_wk, target_wk = info[:, 0], info[:, 1], info[:, 2]
        ys, pm, pc = [], [], []
        for start in fold_starts:
            train = target_wk <= start - horizon
            test = (target_wk >= start) & (target_wk < start + TEST_STEP) & panel["score_mask"][item_idx, target_wk - 1]
            if len(np.unique(target_wk[train])) < MIN_TRAIN_WEEKS or test.sum() == 0:
                continue
            model = _train(X[train], y[train], rounds)
            pred = np.clip(model.predict(X[test]), 0, None)
            current = np.nan_to_num(X[test, FEATURES.index("fcst_t")])
            ys.append(y[test])
            pm.append(pred)
            pc.append(current)
            for i, actual, p_ai, p_cur, origin, target in zip(
                item_idx[test], y[test], pred, current, origin_wk[test], target_wk[test]
            ):
                pred_rows.append(
                    {
                        "item": items[i],
                        "horizon": horizon,
                        "origin_week": int(origin),
                        "target_week": int(target),
                        "sales_qty": float(actual),
                        "ai_qty": float(p_ai),
                        "current_qty": float(p_cur),
                        "is_promo": bool(panel["promo"][i, target - 1]),
                        "dept_name": panel["meta"]["dept_name"].to_list()[int(i)],
                    }
                )
        if not ys:
            continue
        yy, ai, cur = np.concatenate(ys), np.concatenate(pm), np.concatenate(pc)
        summary.append(
            {
                "horizon": horizon,
                "ai_wape": wape(yy, ai),
                "ai_bias": bias(yy, ai),
                "current_wape": wape(yy, cur),
                "current_bias": bias(yy, cur),
                "rows": int(len(yy)),
            }
        )
        print(
            f"H={horizon:>2}  AI WAPE {summary[-1]['ai_wape']:.3f}  "
            f"current {summary[-1]['current_wape']:.3f}"
        )
    return pl.DataFrame(summary), pl.DataFrame(pred_rows) if pred_rows else pl.DataFrame()


def train_final(panel, feats, horizons: list[int], rounds: int, train_week: str) -> Path:
    out = MODELS / train_week
    out.mkdir(parents=True, exist_ok=True)
    for horizon in horizons:
        built = build_rows(panel, feats, horizon)
        if built is None:
            continue
        X, y, _ = built
        model = _train(X, y, rounds)
        model.save_model(str(out / f"lgbm_h{horizon:02d}.txt"))
        print(f"saved {out / f'lgbm_h{horizon:02d}.txt'}")
    (out / "metrics.json").write_text(json.dumps({"horizons": horizons, "rounds": rounds}), encoding="utf-8")
    (MODELS / "latest.json").write_text(json.dumps({"train_week": train_week}), encoding="utf-8")
    return out

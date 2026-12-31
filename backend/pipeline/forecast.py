from __future__ import annotations

import json

import lightgbm as lgb
import numpy as np
import polars as pl

from pipeline.features import N_WEEKS, future_row
from pipeline.paths import MODELS


def load_latest_models() -> tuple[str, dict[int, lgb.Booster]]:
    latest = json.loads((MODELS / "latest.json").read_text(encoding="utf-8"))
    train_week = latest["train_week"]
    folder = MODELS / train_week
    models = {}
    for path in sorted(folder.glob("lgbm_h*.txt")):
        horizon = int(path.stem.split("h")[-1])
        models[horizon] = lgb.Booster(model_file=str(path))
    return train_week, models


def forecast_future(panel, feats, horizons: list[int], item: str | None = None) -> pl.DataFrame:
    _, models = load_latest_models()
    origin = N_WEEKS - 1
    rows = []
    items = panel["items"]
    wanted = {item} if item else None
    last_pog = np.nan_to_num(panel["pog"][:, origin], nan=0.0)
    last_fcst = panel["fcst"][:, origin]
    roll8 = feats["roll8"][:, origin]
    for i, code in enumerate(items):
        if wanted and code not in wanted:
            continue
        if panel["meta"]["item"][i] and feats["n_hist"][i, origin] < 1:
            continue
        fallback = roll8[i] if not np.isnan(roll8[i]) else (last_fcst[i] if not np.isnan(last_fcst[i]) else 0.0)
        current = last_fcst[i] if not np.isnan(last_fcst[i]) else fallback
        for horizon in horizons:
            model = models.get(horizon) or models.get(max(models))
            promo_t = 0.0
            pog_t = float(last_pog[i])
            x = future_row(panel, feats, i, origin, horizon, promo_t, pog_t, float(current)).reshape(1, -1)
            pred = float(np.clip(model.predict(x)[0], 0, None))
            rows.append(
                {
                    "item": code,
                    "horizon": horizon,
                    "week": N_WEEKS + horizon,
                    "ai_qty": pred,
                    "current_qty": float(current),
                    "override_qty": None,
                    "final_qty": pred,
                    "forecast_type": "Normal",
                    "actual_sales": None,
                }
            )
    return pl.DataFrame(rows)

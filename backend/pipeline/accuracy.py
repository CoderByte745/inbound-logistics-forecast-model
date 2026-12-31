from __future__ import annotations

import polars as pl

from pipeline.metrics import bias, wape


def item_accuracy(preds: pl.DataFrame) -> pl.DataFrame:
    if preds.is_empty():
        return pl.DataFrame()
    rows = []
    for item, group in preds.group_by("item"):
        actual = group["sales_qty"].to_list()
        ai = group["ai_qty"].to_list()
        cur = group["current_qty"].to_list()
        code = item[0] if isinstance(item, tuple) else item
        rows.append(
            {
                "item": code,
                "ai_wape": wape(actual, ai),
                "ai_bias": bias(actual, ai),
                "current_wape": wape(actual, cur),
                "current_bias": bias(actual, cur),
                "sales_units": float(sum(actual)),
                "ai_error_units": float(sum(abs(a - s) for a, s in zip(ai, actual))),
                "n_weeks": group.height,
            }
        )
    return pl.DataFrame(rows).sort("ai_error_units", descending=True)


def high_error_weeks(preds: pl.DataFrame, limit: int = 200) -> pl.DataFrame:
    if preds.is_empty():
        return preds
    return (
        preds.with_columns((pl.col("ai_qty") - pl.col("sales_qty")).abs().alias("item_error"))
        .sort("item_error", descending=True)
        .head(limit)
    )


def overall_scores(preds: pl.DataFrame) -> dict:
    if preds.is_empty():
        return {}
    actual = preds["sales_qty"].to_list()
    return {
        "ai_wape": wape(actual, preds["ai_qty"].to_list()),
        "ai_bias": bias(actual, preds["ai_qty"].to_list()),
        "current_wape": wape(actual, preds["current_qty"].to_list()),
        "current_bias": bias(actual, preds["current_qty"].to_list()),
        "rows": preds.height,
    }

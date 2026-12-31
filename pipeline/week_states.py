from __future__ import annotations

import polars as pl


def classify_week_states(sales: pl.DataFrame) -> tuple[pl.DataFrame, pl.DataFrame]:
    weekly = (
        sales.group_by(["item", "week"])
        .agg(
            pl.col("forecast_type").unique().sort().str.join("+"),
            pl.col("forecast_qty").sum(),
            pl.col("sales_qty").sum(),
            pl.col("pog_stores").max(),
            pl.col("asp").max(),
        )
        .sort(["item", "week"])
    )

    item_totals = weekly.group_by("item").agg(
        pl.col("forecast_qty").sum().alias("forecast_sum"),
        pl.col("sales_qty").sum().alias("sales_sum"),
        pl.col("pog_stores").fill_null(0).sum().alias("pog_sum"),
        pl.len().alias("n_weeks"),
    )
    ignored = item_totals.filter(
        (pl.col("forecast_sum") == 0) & (pl.col("sales_sum") == 0) & (pl.col("pog_sum") == 0)
    ).select("item")

    labeled = weekly.join(ignored.with_columns(pl.lit(True).alias("ignored_item")), on="item", how="left")
    labeled = labeled.with_columns(
        pl.col("ignored_item").fill_null(False),
        pl.col("forecast_qty").fill_null(0),
        pl.col("sales_qty").fill_null(0),
        pl.col("pog_stores").fill_null(0),
        pl.col("forecast_type").str.contains("(?i)promo").alias("is_promo"),
    )

    state = (
        pl.when(pl.col("ignored_item"))
        .then(pl.lit("ignored_item"))
        .when((pl.col("forecast_qty") == 0) & (pl.col("sales_qty") > 0))
        .then(pl.lit("forecast_gap"))
        .when((pl.col("forecast_qty") > 0) & (pl.col("sales_qty") == 0) & (pl.col("pog_stores") <= 0))
        .then(pl.lit("promo_delay"))
        .when((pl.col("forecast_qty") > 0) & (pl.col("sales_qty") > 0) & (pl.col("pog_stores") <= 0))
        .then(pl.lit("one_off"))
        .when(
            (pl.col("forecast_qty") == 0)
            & (pl.col("sales_qty") == 0)
            & (pl.col("pog_stores") <= 0)
        )
        .then(pl.lit("inactive_gap"))
        .when((pl.col("pog_stores") > 0) & (pl.col("sales_qty") == 0))
        .then(pl.lit("ranged_zero_sales"))
        .when((pl.col("pog_stores") > 0) & (pl.col("sales_qty") > 0))
        .then(pl.lit("ranged_selling"))
        .otherwise(pl.lit("inactive_gap"))
    )
    labeled = labeled.with_columns(state.alias("week_state"))
    items = (
        labeled.group_by("item")
        .agg(
            pl.col("week_state").eq("ignored_item").all().alias("ignored"),
            pl.col("week_state").eq("one_off").any().alias("has_one_off"),
            pl.col("week_state").eq("forecast_gap").sum().alias("forecast_gap_weeks"),
            pl.col("week_state").eq("promo_delay").sum().alias("promo_delay_weeks"),
            pl.col("sales_qty").sum().alias("sales_52w"),
        )
    )
    return labeled, items

from __future__ import annotations

import polars as pl

from pipeline.paths import WORKBOOK


FS_RENAME = {
    "Item": "item",
    "Week": "week",
    "Forecast Type": "forecast_type",
    "Forecast Qty (Unit)": "forecast_qty",
    "Sales Qty (Unit)": "sales_qty",
    "ASP": "asp",
    "No of POG stores": "pog_stores",
}

IM_RENAME = {
    "Item Code": "item",
    "BU": "bu",
    "BU Name": "bu_name",
    "DEPT": "dept",
    "DEPT Name": "dept_name",
    "Class": "class_code",
    "Brand": "brand",
    "Split": "split_qty",
    "Inner": "inner_qty",
    "Supplier": "supplier",
    "Leadtime (Days)": "leadtime_days",
    "COO": "coo",
}


def _week_int(col: str) -> pl.Expr:
    return (
        pl.col(col)
        .cast(pl.Utf8)
        .str.strip_chars()
        .str.replace(r"^0+", "")
        .replace("", "0")
        .cast(pl.Int32)
    )


def load_workbook(path=None) -> dict[str, pl.DataFrame]:
    path = path or WORKBOOK
    fs = pl.read_excel(path, sheet_name="Forecast vs Sales Table").rename(FS_RENAME)
    fs = fs.with_columns(
        pl.col("item").cast(pl.Utf8).str.strip_chars(),
        _week_int("week").alias("week"),
        pl.col("forecast_type").cast(pl.Utf8).str.strip_chars(),
        pl.col("forecast_qty").cast(pl.Float64),
        pl.col("sales_qty").cast(pl.Float64),
        pl.col("asp").cast(pl.Float64),
        pl.col("pog_stores").cast(pl.Float64),
    ).filter(pl.col("item").is_not_null() & pl.col("week").is_between(1, 52))

    im = pl.read_excel(path, sheet_name="Item Master").rename(IM_RENAME)
    im = im.with_columns(
        [
            pl.col(c).cast(pl.Utf8).str.strip_chars()
            for c in ["item", "bu", "bu_name", "dept", "dept_name", "class_code", "supplier", "coo"]
        ]
        + [
            pl.col("brand").cast(pl.Utf8),
            pl.col("split_qty").cast(pl.Float64),
            pl.col("inner_qty").cast(pl.Float64),
            pl.col("leadtime_days").cast(pl.Float64),
        ]
    ).unique(subset=["item"], keep="first")

    moq = pl.read_excel(path, sheet_name="MOQ Sample")
    return {"sales": fs, "master": im, "moq": moq}

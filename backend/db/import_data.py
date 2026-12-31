from __future__ import annotations

import json
import math

import polars as pl

from db.connect import connect
from pipeline.paths import PROCESSED


def _read(name: str) -> pl.DataFrame:
    path = PROCESSED / f"{name}.csv"
    if not path.exists():
        raise FileNotFoundError(path)
    return pl.read_csv(path)


def import_processed() -> None:
    sales = _read("sales_weekly")
    weekly = _read("week_states")
    master = _read("item_master")
    flags = _read("item_flags")
    moq = _read("moq_sample")
    forecast = _read("item_forecast") if (PROCESSED / "item_forecast.csv").exists() else pl.DataFrame()
    accuracy = _read("item_accuracy") if (PROCESSED / "item_accuracy.csv").exists() else pl.DataFrame()

    conn = connect()
    cur = conn.cursor()
    cur.execute("DELETE FROM items")
    cur.execute("DELETE FROM sales_weekly")
    cur.execute("DELETE FROM item_accuracy")
    cur.execute("DELETE FROM forecasts")
    cur.execute("DELETE FROM order_rules")

    ignored = set(flags.filter(pl.col("ignored") == True)["item"].to_list()) if "ignored" in flags.columns else set()
    case_by_item = {}
    if moq.height:
        for row in moq.iter_rows(named=True):
            item = str(row.get("Item") or "").strip()
            if not item or item == "Item":
                continue
            case_by_item[item] = row

    for row in master.iter_rows(named=True):
        item = row["item"]
        moq_row = case_by_item.get(item, {})
        case_pack = moq_row.get("Case") or row.get("inner_qty") or 1
        cur.execute(
            """INSERT INTO items(item, supplier, department, dept_name, class_code, brand, split_qty, inner_qty,
               case_pack, leadtime_days, coo, status, ignored)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                item,
                row.get("supplier"),
                row.get("dept"),
                row.get("dept_name"),
                row.get("class_code"),
                str(row.get("brand") or ""),
                row.get("split_qty"),
                row.get("inner_qty"),
                float(case_pack) if case_pack not in (None, "") else 1,
                row.get("leadtime_days") or 28,
                row.get("coo"),
                "active",
                1 if item in ignored else 0,
            ),
        )

    states = {(r["item"], r["week"]): r["week_state"] for r in weekly.iter_rows(named=True)}
    for row in sales.iter_rows(named=True):
        cur.execute(
            """INSERT INTO sales_weekly(item, week, forecast_type, forecast_qty, sales_qty, asp, pog_stores, week_state)
               VALUES (?,?,?,?,?,?,?,?)""",
            (
                row["item"],
                row["week"],
                row["forecast_type"],
                row["forecast_qty"],
                row["sales_qty"],
                row["asp"],
                row["pog_stores"],
                states.get((row["item"], row["week"])),
            ),
        )

    if accuracy.height:
        for row in accuracy.iter_rows(named=True):
            cur.execute(
                """INSERT INTO item_accuracy(item, ai_wape, ai_bias, current_wape, current_bias, sales_units, ai_error_units)
                   VALUES (?,?,?,?,?,?,?)""",
                (
                    row["item"],
                    row.get("ai_wape"),
                    row.get("ai_bias"),
                    row.get("current_wape"),
                    row.get("current_bias"),
                    row.get("sales_units"),
                    row.get("ai_error_units"),
                ),
            )

    if forecast.height:
        for row in forecast.iter_rows(named=True):
            cur.execute(
                """INSERT INTO forecasts(item, week, horizon, ai_qty, current_qty, override_qty, final_qty, forecast_type)
                   VALUES (?,?,?,?,?,?,?,?)""",
                (
                    row["item"],
                    row["week"],
                    row["horizon"],
                    row["ai_qty"],
                    row["current_qty"],
                    row.get("override_qty"),
                    row["final_qty"],
                    row.get("forecast_type") or "Normal",
                ),
            )

    if moq.height:
        for row in moq.iter_rows(named=True):
            item = str(row.get("Item") or "").strip()
            supplier = str(row.get("Supplier") or "").strip()
            if not item or item in {"Item", "Supplier"} or supplier == "Supplier":
                continue
            remark = str(row.get("Remark") or "")
            cur.execute(
                "INSERT INTO order_rules(item, supplier, brand, rule_type, value, remark) VALUES (?,?,?,?,?,?)",
                (item, supplier, str(row.get("Brand") or ""), "case", str(row.get("Case") or ""), remark),
            )
            if "By Layer" in remark:
                cur.execute(
                    "INSERT INTO order_rules(item, supplier, brand, rule_type, value, remark) VALUES (?,?,?,?,?,?)",
                    (item, supplier, str(row.get("Brand") or ""), "layer", str(row.get("Case") or ""), remark),
                )
            if "By Brand Mix MOQ" in remark:
                cur.execute(
                    "INSERT INTO order_rules(item, supplier, brand, rule_type, value, remark) VALUES (?,?,?,?,?,?)",
                    (item, supplier, str(row.get("Brand") or ""), "brand_moq", remark, remark),
                )

    cur.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('imported', '1')")
    conn.commit()
    conn.close()


if __name__ == "__main__":
    import sys
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from applog import setup_logging

    logger = setup_logging("parknshop.db")
    logger.info("Importing processed forecast tables")
    import_processed()
    logger.info("Imported processed tables")

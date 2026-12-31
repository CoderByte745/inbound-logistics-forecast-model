from __future__ import annotations

import json
from collections import defaultdict

from db.connect import connect
from llm.client import explain
from planning.engine import ItemInput, SupplierInput, plan_supplier


def _avg(values: list[float]) -> float:
    clean = [v for v in values if v is not None]
    return sum(clean) / len(clean) if clean else 0.0


def _spread(values: list[float]) -> float:
    clean = [v for v in values if v is not None]
    if len(clean) < 2:
        return 0.0
    mean = sum(clean) / len(clean)
    var = sum((v - mean) ** 2 for v in clean) / (len(clean) - 1)
    return var ** 0.5


def run_plan() -> None:
    conn = connect()
    cur = conn.cursor()
    items = cur.execute("SELECT * FROM items WHERE ignored = 0").fetchall()
    sales = cur.execute(
        "SELECT item, sales_qty FROM sales_weekly WHERE week_state IN ('ranged_selling','forecast_gap','one_off')"
    ).fetchall()
    sales_map: dict[str, list[float]] = defaultdict(list)
    for row in sales:
        sales_map[row["item"]].append(row["sales_qty"] or 0)
    forecasts = cur.execute("SELECT * FROM forecasts ORDER BY item, horizon").fetchall()
    fc_map: dict[str, list[float]] = defaultdict(list)
    for row in forecasts:
        qty = row["override_qty"] if row["override_qty"] is not None else row["ai_qty"]
        fc_map[row["item"]].append(qty or 0)
    accuracy = {row["item"]: row for row in cur.execute("SELECT * FROM item_accuracy").fetchall()}
    stock = {row["item"]: row for row in cur.execute("SELECT * FROM stock_weekly").fetchall()}
    arrivals_rows = cur.execute("SELECT * FROM arrivals").fetchall()
    arrivals: dict[str, dict[int, float]] = defaultdict(dict)
    for row in arrivals_rows:
        arrivals[row["item"]][row["week"]] = arrivals[row["item"]].get(row["week"], 0) + (row["qty"] or 0)
    minimums = {row["item"]: row["min_weeks"] for row in cur.execute("SELECT * FROM safety_minimums").fetchall()}
    supplier_rows = {row["supplier"]: row for row in cur.execute("SELECT * FROM suppliers").fetchall()}
    rules = cur.execute("SELECT * FROM order_rules").fetchall()
    item_moq = {}
    supplier_mov = {}
    for rule in rules:
        if rule["rule_type"] == "case" and rule["value"]:
            try:
                item_moq[rule["item"]] = 0
            except ValueError:
                pass
        remark = rule["remark"] or ""
        if "MOV" in remark:
            supplier_mov.setdefault(rule["supplier"], None)

    by_supplier: dict[str, list[ItemInput]] = defaultdict(list)
    for row in items:
        hist = sales_map.get(row["item"], [])
        forecast = fc_map.get(row["item"]) or [ _avg(hist) ] * 19
        avg = _avg(forecast) or _avg(hist)
        acc = accuracy.get(row["item"])
        error = (acc["ai_wape"] or 0) * avg if acc and acc["ai_wape"] is not None else _spread(hist)
        stock_row = stock.get(row["item"])
        by_supplier[row["supplier"]].append(
            ItemInput(
                code=row["item"],
                supplier=row["supplier"],
                department=row["dept_name"] or row["department"] or "",
                lead_days=row["leadtime_days"] or 28,
                case_pack=int(row["case_pack"] or row["inner_qty"] or 1),
                item_moq_cases=item_moq.get(row["item"], 0),
                avg_weekly=avg,
                demand_spread=_spread(hist),
                forecast_error=error,
                min_weeks=minimums.get(row["item"], 2),
                dc_stock=None if stock_row is None else stock_row["dc_qty"],
                arrivals=arrivals.get(row["item"], {}),
                forecast=forecast,
                status=row["status"],
                sales_52w=sum(hist),
                ai_wape=None if acc is None else acc["ai_wape"],
                current_wape=None if acc is None else acc["current_wape"],
                ai_bias=None if acc is None else acc["ai_bias"],
                current_bias=None if acc is None else acc["current_bias"],
            )
        )

    cur.execute("DELETE FROM item_plans")
    cur.execute("DELETE FROM suppliers")
    for supplier, group in by_supplier.items():
        stored = supplier_rows.get(supplier)
        review = stored["review_weeks"] if stored else None
        summary, plans = plan_supplier(
            SupplierInput(code=supplier, mov_hkd=None, review_weeks=review),
            group,
        )
        cur.execute(
            """INSERT INTO suppliers(supplier, review_weeks, recommended_weeks, mov_hkd, moq_cases, needs_purchase_cost)
               VALUES (?,?,?,?,?,?)""",
            (supplier, review or summary["review_weeks"], summary["review_weeks"], None, None, 1),
        )
        item_lookup = {item.code: item for item in group}
        for plan in plans:
            item = item_lookup[plan.code]
            payload = {
                "item": item.code,
                "supplier": item.supplier,
                "department": item.department,
                "demand_spread_pct": round(100 * (item.demand_spread / item.avg_weekly), 1) if item.avg_weekly else 0,
                "forecast_error_pct": round(100 * (item.forecast_error / item.avg_weekly), 1) if item.avg_weekly else 0,
                "lead_days": item.lead_days,
                "avg_weekly_forecast": round(item.avg_weekly, 1),
                "sales_52w": round(item.sales_52w, 1),
                "review_weeks": plan.review_weeks,
                "ai_weeks": round(plan.ai_safety_units / item.avg_weekly, 1) if item.avg_weekly else 0,
                "ai_units": plan.ai_safety_units,
                "min_weeks": item.min_weeks,
                "min_units": plan.min_safety_units,
                "final_units": plan.safety_units,
            }
            text = explain("safety_stock", payload)
            cur.execute(
                """INSERT INTO item_plans(item, supplier, status, safety_units, ai_safety_units, min_safety_units,
                   order_by_week, recommended_cases, units_needed, signs, explanation)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                (
                    plan.code,
                    plan.supplier,
                    plan.status,
                    plan.safety_units,
                    plan.ai_safety_units,
                    plan.min_safety_units,
                    plan.order_by_week,
                    plan.recommended_cases,
                    plan.units_needed,
                    json.dumps(plan.signs),
                    text,
                ),
            )
        cycle_payload = {
            "supplier": supplier,
            "item_count": len(group),
            "review_weeks": summary["review_weeks"],
            "safe": summary["safe"],
            "needs_purchase_cost": True,
        }
        cur.execute(
            "INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)",
            (f"cycle:{supplier}", explain("review_cycle", cycle_payload)),
        )
    cur.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('planned', '1')")
    conn.commit()
    conn.close()


if __name__ == "__main__":
    import sys
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from applog import setup_logging

    logger = setup_logging("parknshop.db")
    logger.info("Running indent plan")
    run_plan()
    logger.info("Indent plan finished")

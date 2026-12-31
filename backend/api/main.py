from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from db.connect import connect
from db.import_data import import_processed
from db.plan_run import run_plan
from db.simulate import simulate_planning_inputs
from applog import setup_logging
from pipeline.paths import DATA, FRONTEND, PROCESSED, ROOT

logger = setup_logging("parknshop.backend")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    host = os.environ.get("API_HOST", "127.0.0.1")
    port = os.environ.get("API_PORT", "8000")
    logger.info("Backend starting")
    logger.info("Bind address: http://%s:%s", host, port)
    logger.info("Repo root: %s", ROOT)
    logger.info("Data path: %s", DATA)
    logger.info("Frontend path: %s exists=%s", FRONTEND, FRONTEND.exists())
    logger.info("Processed forecast path: %s exists=%s", PROCESSED, PROCESSED.exists())
    logger.info(
        "LLM configured: base_url=%s model=%s key_set=%s",
        bool(os.environ.get("LLM_BASE_URL")),
        os.environ.get("LLM_MODEL", "qwen"),
        bool(os.environ.get("LLM_API_KEY")),
    )
    yield
    logger.info("Backend shutting down")


app = FastAPI(title="PARKnSHOP Indent Planner", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def rows(sql: str, params: tuple = ()):
    conn = connect()
    data = [dict(row) for row in conn.execute(sql, params).fetchall()]
    conn.close()
    return data


def one(sql: str, params: tuple = ()):
    found = rows(sql, params)
    return found[0] if found else None


@app.get("/api/health")
def health():
    return {"ok": True}


@app.post("/api/bootstrap")
def bootstrap():
    if not (PROCESSED / "item_master.csv").exists():
        raise HTTPException(400, "Forecast not run")
    import_processed()
    simulate_planning_inputs()
    run_plan()
    return {"ok": True}


@app.get("/api/summary")
def summary():
    conn = connect()
    meta = {row["key"]: row["value"] for row in conn.execute("SELECT * FROM meta").fetchall()}
    gap = conn.execute(
        "SELECT COUNT(*) AS n FROM sales_weekly WHERE week_state = 'forecast_gap'"
    ).fetchone()["n"]
    late = conn.execute("SELECT COUNT(*) AS n FROM item_plans WHERE status = 'Late'").fetchone()["n"]
    due = conn.execute("SELECT COUNT(*) AS n FROM item_plans WHERE status = 'Due'").fetchone()["n"]
    source = meta.get("planning_source", "simulated")
    overall = {}
    path = PROCESSED / "overall_accuracy.json"
    if path.exists():
        overall = json.loads(path.read_text(encoding="utf-8"))
    conn.close()
    return {
        "forecast_gap_weeks": gap,
        "late": late,
        "due": due,
        "planning_source": source,
        "accuracy": overall,
        "planned": meta.get("planned") == "1",
    }


@app.get("/api/forecast-analysis")
def forecast_analysis():
    overall = {}
    path = PROCESSED / "overall_accuracy.json"
    if path.exists():
        overall = json.loads(path.read_text(encoding="utf-8"))
    horizon = []
    hpath = PROCESSED / "horizon_accuracy.csv"
    if hpath.exists():
        import polars as pl

        horizon = pl.read_csv(hpath).to_dicts()
    states = rows(
        """SELECT week_state, COUNT(*) AS weeks, COUNT(DISTINCT item) AS items,
                  SUM(forecast_qty) AS forecast_units, SUM(sales_qty) AS sales_units
           FROM sales_weekly GROUP BY week_state ORDER BY weeks DESC"""
    )
    items = rows(
        """SELECT a.*, i.supplier, i.dept_name
           FROM item_accuracy a JOIN items i ON i.item = a.item
           ORDER BY a.ai_error_units DESC LIMIT 200"""
    )
    high_weeks = []
    wpath = PROCESSED / "high_error_weeks.csv"
    if wpath.exists():
        import polars as pl

        high_weeks = pl.read_csv(wpath).head(100).to_dicts()
    by_dept = rows(
        """SELECT i.dept_name AS department,
                  AVG(a.ai_wape) AS ai_wape, AVG(a.current_wape) AS current_wape,
                  AVG(a.ai_bias) AS ai_bias, AVG(a.current_bias) AS current_bias
           FROM item_accuracy a JOIN items i ON i.item = a.item
           GROUP BY i.dept_name ORDER BY i.dept_name"""
    )
    promo = rows(
        """SELECT forecast_type, COUNT(*) AS weeks, SUM(sales_qty) AS sales_units
           FROM sales_weekly WHERE week_state = 'ranged_selling' GROUP BY forecast_type"""
    )
    return {
        "overall": overall,
        "horizon": horizon,
        "states": states,
        "items": items,
        "high_weeks": high_weeks,
        "departments": by_dept,
        "promo": promo,
    }


@app.get("/api/items")
def list_items(q: str = "", supplier: str = "", status: str = "", limit: int = 100, offset: int = 0):
    sql = """SELECT i.*, p.status AS plan_status, p.safety_units, p.order_by_week, p.recommended_cases,
                    p.signs, a.ai_wape, a.current_wape, a.ai_bias, a.current_bias, s.dc_qty, s.source
             FROM items i
             LEFT JOIN item_plans p ON p.item = i.item
             LEFT JOIN item_accuracy a ON a.item = i.item
             LEFT JOIN stock_weekly s ON s.item = i.item
             WHERE i.ignored = 0"""
    params: list = []
    if q:
        sql += " AND (i.item LIKE ? OR i.supplier LIKE ?)"
        params += [f"%{q}%", f"%{q}%"]
    if supplier:
        sql += " AND i.supplier = ?"
        params.append(supplier)
    if status:
        sql += " AND p.status = ?"
        params.append(status)
    sql += " ORDER BY i.item LIMIT ? OFFSET ?"
    params += [limit, offset]
    data = rows(sql, tuple(params))
    for row in data:
        row["signs"] = json.loads(row["signs"] or "[]")
    total = one("SELECT COUNT(*) AS n FROM items WHERE ignored = 0")["n"]
    return {"total": total, "rows": data}


@app.get("/api/items/{item}")
def item_detail(item: str):
    master = one("SELECT * FROM items WHERE item = ?", (item,))
    if not master:
        raise HTTPException(404, "Unknown item")
    plan = one("SELECT * FROM item_plans WHERE item = ?", (item,))
    acc = one("SELECT * FROM item_accuracy WHERE item = ?", (item,))
    stock = one("SELECT * FROM stock_weekly WHERE item = ?", (item,))
    history = rows("SELECT * FROM sales_weekly WHERE item = ? ORDER BY week", (item,))
    future = rows("SELECT * FROM forecasts WHERE item = ? ORDER BY horizon", (item,))
    arrivals = rows("SELECT * FROM arrivals WHERE item = ? ORDER BY week", (item,))
    decision = one("SELECT * FROM item_decisions WHERE item = ?", (item,))
    supplier = one("SELECT * FROM suppliers WHERE supplier = ?", (master["supplier"],))
    cycle_text = one("SELECT value FROM meta WHERE key = ?", (f"cycle:{master['supplier']}",))
    if plan:
        plan["signs"] = json.loads(plan["signs"] or "[]")
    return {
        "item": master,
        "plan": plan,
        "accuracy": acc,
        "stock": stock,
        "history": history,
        "future": future,
        "arrivals": arrivals,
        "decision": decision,
        "supplier": supplier,
        "cycle_explanation": None if cycle_text is None else cycle_text["value"],
    }


class DelistBody(BaseModel):
    status: str


@app.post("/api/items/{item}/status")
def set_status(item: str, body: DelistBody):
    if body.status not in {"active", "delisted"}:
        raise HTTPException(400, "status must be active or delisted")
    conn = connect()
    conn.execute("UPDATE items SET status = ? WHERE item = ?", (body.status, item))
    conn.commit()
    conn.close()
    run_plan()
    return {"ok": True}


class OverrideBody(BaseModel):
    week: int
    qty: float | None


@app.post("/api/items/{item}/forecast")
def override_forecast(item: str, body: OverrideBody):
    conn = connect()
    conn.execute(
        "UPDATE forecasts SET override_qty = ?, final_qty = COALESCE(?, ai_qty) WHERE item = ? AND week = ?",
        (body.qty, body.qty, item, body.week),
    )
    conn.commit()
    conn.close()
    run_plan()
    return {"ok": True}


class DecisionBody(BaseModel):
    final_cases: int
    reason: str = ""
    approved: bool = True


@app.post("/api/items/{item}/decision")
def decide(item: str, body: DecisionBody):
    plan = one("SELECT recommended_cases FROM item_plans WHERE item = ?", (item,))
    if not plan:
        raise HTTPException(404, "No plan")
    if body.final_cases != plan["recommended_cases"] and not body.reason:
        raise HTTPException(400, "Override reason required")
    conn = connect()
    conn.execute(
        """INSERT OR REPLACE INTO item_decisions(item, final_cases, reason, approved, version)
           VALUES (?,?,?,?, COALESCE((SELECT version FROM item_decisions WHERE item = ?), 0) + 1)""",
        (item, body.final_cases, body.reason, 1 if body.approved else 0, item),
    )
    conn.commit()
    conn.close()
    return {"ok": True}


class ReviewBody(BaseModel):
    review_weeks: int


@app.post("/api/suppliers/{supplier}/review")
def set_review(supplier: str, body: ReviewBody):
    if body.review_weeks < 1:
        raise HTTPException(400, "Review frequency must be a whole number of weeks")
    conn = connect()
    conn.execute(
        "INSERT OR REPLACE INTO suppliers(supplier, review_weeks, recommended_weeks, needs_purchase_cost) VALUES (?,?,?,1)",
        (supplier, body.review_weeks, body.review_weeks),
    )
    conn.commit()
    conn.close()
    run_plan()
    return {"ok": True}


@app.get("/api/suppliers")
def suppliers():
    return rows(
        """SELECT s.*, COUNT(i.item) AS items
           FROM suppliers s LEFT JOIN items i ON i.supplier = s.supplier AND i.ignored = 0
           GROUP BY s.supplier ORDER BY s.supplier"""
    )


@app.get("/api/orders")
def orders():
    data = rows(
        """SELECT p.*, i.dept_name, i.leadtime_days, s.dc_qty, s.source, d.final_cases, d.reason, d.approved
           FROM item_plans p
           JOIN items i ON i.item = p.item
           LEFT JOIN stock_weekly s ON s.item = p.item
           LEFT JOIN item_decisions d ON d.item = p.item
           WHERE p.status IN ('Late','Due','Delisted')
           ORDER BY p.order_by_week, p.item"""
    )
    for row in data:
        row["signs"] = json.loads(row["signs"] or "[]")
    return data


@app.post("/api/purchase-orders/{supplier}")
def approve_po(supplier: str):
    pending = rows(
        """SELECT p.item, p.recommended_cases, d.approved, d.final_cases
           FROM item_plans p LEFT JOIN item_decisions d ON d.item = p.item
           WHERE p.supplier = ? AND p.status IN ('Late','Due')""",
        (supplier,),
    )
    if any(not row["approved"] for row in pending):
        raise HTTPException(400, "Review items first")
    conn = connect()
    conn.execute(
        "INSERT OR REPLACE INTO purchase_orders(po_id, supplier, week, status, payload) VALUES (?,?,?,?,?)",
        (f"W01-{supplier}", supplier, 1, "Approved", json.dumps(pending)),
    )
    conn.commit()
    conn.close()
    return {"ok": True, "note": "Local review record only. Nothing is sent to ERP."}


@app.get("/api/purchase-orders")
def purchase_orders():
    return rows("SELECT * FROM purchase_orders ORDER BY week DESC, supplier")


@app.get("/api/inputs/{kind}")
def get_inputs(kind: str):
    if kind == "stock":
        return rows("SELECT * FROM stock_weekly ORDER BY item LIMIT 500")
    if kind == "arrivals":
        return rows("SELECT * FROM arrivals ORDER BY item, week LIMIT 500")
    if kind == "sales":
        return rows("SELECT * FROM sales_weekly WHERE week = 52 ORDER BY item LIMIT 500")
    if kind == "promotions":
        return rows("SELECT * FROM promotions")
    if kind == "minimums":
        return rows("SELECT * FROM safety_minimums")
    raise HTTPException(404, "Unknown input")


if FRONTEND.exists():
    app.mount("/", StaticFiles(directory=FRONTEND, html=True), name="frontend")
else:
    logger.warning("Frontend directory missing: %s", FRONTEND)

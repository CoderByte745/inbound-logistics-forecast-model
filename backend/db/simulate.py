from __future__ import annotations

from db.connect import connect


def simulate_planning_inputs() -> None:
    conn = connect()
    cur = conn.cursor()
    existing = cur.execute("SELECT COUNT(*) AS n FROM stock_weekly WHERE source = 'real'").fetchone()["n"]
    if existing:
        conn.close()
        return
    cur.execute("DELETE FROM stock_weekly WHERE source = 'simulated'")
    cur.execute("DELETE FROM arrivals WHERE source = 'simulated'")
    items = cur.execute(
        """SELECT i.item, i.leadtime_days, i.case_pack,
                  COALESCE(AVG(s.sales_qty), 0) AS avg_sales
           FROM items i
           LEFT JOIN sales_weekly s ON s.item = i.item AND s.week_state = 'ranged_selling'
           WHERE i.ignored = 0
           GROUP BY i.item"""
    ).fetchall()
    for row in items:
        avg = float(row["avg_sales"] or 0)
        pack = max(1, int(row["case_pack"] or 1))
        dc = max(0, round(avg * 3))
        cur.execute(
            "INSERT OR REPLACE INTO stock_weekly(item, dc_qty, source) VALUES (?,?,?)",
            (row["item"], dc, "simulated"),
        )
        lead = max(1, int(((row["leadtime_days"] or 28) + 6) // 7))
        if avg > 0:
            qty = pack * max(1, round(avg / pack))
            cur.execute(
                "INSERT OR REPLACE INTO arrivals(item, week, qty, kind, source) VALUES (?,?,?,?,?)",
                (row["item"], min(lead, 8), qty, "open_po", "simulated"),
            )
    cur.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('planning_source', 'simulated')")
    conn.commit()
    conn.close()


if __name__ == "__main__":
    import sys
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from applog import setup_logging

    logger = setup_logging("parknshop.db")
    logger.info("Simulating DC stock, Open PO, and GIT")
    simulate_planning_inputs()
    logger.info("Simulated DC stock, Open PO, and GIT")
